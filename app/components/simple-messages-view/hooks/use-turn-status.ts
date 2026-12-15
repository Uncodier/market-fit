import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { readOriginalAction } from './original-assistant-action'
import { bindTurnInstance, forgetTurn, hostFingerprint, matchesDraft, restoreTurn, saveTurnClock, type PendingTurn as Turn } from './pending-turn-storage'
import type { HostScreenContext } from '@/app/components/screen-assistant/host-screen'

export const TURN_IDLE_MS = 5 * 60_000
type Phase = 'waiting' | 'running' | 'unknown' | 'unconfirmed' | 'completed' | 'failed' | 'paused' | 'stopped' | 'cancelled'
type Check = { turn: Turn; phase: Phase; quietSince: number; foundInstance?: string; userLogId?: string; recoveredTerminal?: boolean }
const terminal = new Set(['completed', 'failed', 'paused', 'stopped', 'cancelled'])

export function useTurnStatus(scope: string, actor?: string, siteId?: string, instanceId?: string) {
  const [check, setCheck] = useState<Check | null>(null)
  const active = check?.turn.scope === scope ? check : null
  const latest = useRef<Check | null>(null)
  const publish = useCallback((value: Check | null) => {
    if (value && terminal.has(value.phase)) forgetTurn(value.turn)
    latest.current = value; setCheck(value)
  }, [])
  const start = useCallback((turn: Turn, phase: 'waiting' | 'running' = 'waiting') => {
    if (latest.current?.turn.requestId === turn.requestId && latest.current.turn.scope === turn.scope) return
    publish({ turn, phase, quietSince: turn.quietSince ?? Date.now() })
  }, [publish])
  // A successful stream is terminal even if the last cached action still says running.
  // Keep its ID as a fence against rediscovery, without triggering a recovery reload.
  const finishStream = useCallback((turn: Turn) => {
    const current = latest.current
    if (current?.turn.requestId === turn.requestId && !terminal.has(current.phase)) {
      publish({ turn, phase: 'completed', quietSince: Date.now() })
    }
  }, [publish])
  const observe = useCallback((requestId: string, at: number, status?: string, foundInstance?: string, userLogId?: string) => {
    const current = latest.current
    if (current?.turn.requestId !== requestId || terminal.has(current.phase)) return
    const knownInstance = current.turn.instanceId ?? current.foundInstance
    if (foundInstance && knownInstance && foundInstance !== knownInstance) return
    if (current.phase === 'unconfirmed' && status !== 'completed' && status !== 'paused') return
    const phase = status && terminal.has(status) ? status as Phase : status === 'running' || status === 'unconfirmed' ? status : current.phase
    const quietSince = Math.max(current.quietSince, Math.min(at, Date.now()))
    if (phase !== current.phase || quietSince > current.quietSince || (foundInstance && !current.foundInstance)) {
      publish({ ...current, phase, quietSince, ...(userLogId && { userLogId }), ...(foundInstance && { foundInstance, turn: { ...current.turn, instanceId: foundInstance } }) })
    }
  }, [publish])
  const clear = useCallback((requestId?: string) => {
    if (!requestId || latest.current?.turn.requestId === requestId) publish(null)
  }, [publish])
  // A retry key is only valid for its original authenticated destination.
  const retryForDraft = (message: string, activity: string, host?: HostScreenContext) =>
    active && latest.current === active && active.phase === 'unknown' && actor && active.turn.actor === actor &&
    active.turn.instanceId === instanceId && matchesDraft(active.turn, message, activity) &&
    active.turn.hostFingerprint === hostFingerprint(active.turn.requestId, host) ? active.turn : null
  const guardDraft = (message: string, activity: string) => {
    if (active && !terminal.has(active.phase) && matchesDraft(active.turn, message, activity)) return true
    const saved = restoreTurn(actor, siteId, instanceId, { message, activity })
    if (!saved) return false
    start(saved)
    return true
  }

  useLayoutEffect(() => {
    const saved = restoreTurn(actor, siteId, instanceId)
    // Restore before the new conversation can accept input; a passive effect leaves a duplicate-send window.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    publish(saved ? { turn: saved, phase: 'waiting', quietSince: saved.quietSince ?? Date.now() } : null)
    const persistClock = () => {
      const current = latest.current
      if (current && !terminal.has(current.phase)) saveTurnClock(current.turn, current.quietSince)
    }
    window.addEventListener('pagehide', persistClock)
    return () => { window.removeEventListener('pagehide', persistClock); persistClock() }
  }, [scope, actor, siteId, instanceId, publish])
  useEffect(() => {
    if (!active || terminal.has(active.phase)) return
    const controller = new AbortController()
    let deadline: ReturnType<typeof setTimeout>
    const fallback = active.phase === 'running' || active.phase === 'unconfirmed' ? active.phase : 'unknown'
    const finish = (phase: Phase, foundInstance = active.foundInstance) => {
      if (controller.signal.aborted || latest.current !== active) return
      controller.abort(); clearTimeout(deadline)
      if (foundInstance) bindTurnInstance(active.turn, foundInstance)
      publish({ ...active, phase, quietSince: Date.now(), foundInstance, recoveredTerminal: terminal.has(phase) })
    }
    const timer = setTimeout(async () => {
      if (latest.current !== active) return
      deadline = setTimeout(() => finish(fallback), 15_000)
      const row = await readOriginalAction(active.turn, controller.signal, active.phase === 'unconfirmed', active.userLogId).catch(() => null)
      const status = row?.status
      // A failed run can leave a stale running (or failed) action. Do not turn
      // that into a live execution, a retry affordance, or a task failure.
      const confirmed = active.phase === 'unconfirmed' ? status === 'completed' || status === 'paused'
        : typeof status === 'string' && (status === 'running' || terminal.has(status))
      finish(confirmed ? status as Phase : fallback, row?.instance_id ?? undefined)
    }, Math.max(0, active.quietSince + TURN_IDLE_MS - Date.now()))
    return () => { controller.abort(); clearTimeout(timer); clearTimeout(deadline) }
  }, [active, publish])
  return { check: active, start, observe, finishStream, retryForDraft, guardDraft, clear }
}