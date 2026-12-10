import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { bindTurnInstance, forgetTurn, matchesDraft, restoreTurn, saveTurnClock, type PendingTurn as Turn } from './pending-turn-storage'

export const TURN_IDLE_MS = 5 * 60_000
type Phase = 'waiting' | 'running' | 'unknown' | 'completed' | 'failed' | 'paused' | 'stopped' | 'cancelled'
type Check = { turn: Turn; phase: Phase; quietSince: number; foundInstance?: string; recoveredTerminal?: boolean }
const terminal = new Set(['completed', 'failed', 'paused', 'stopped', 'cancelled'])

/** Read the original durable action only. A missing row is not proof that a POST was rejected. */
async function readTurn(turn: Turn, signal: AbortSignal) {
  if (!turn.actor && !turn.instanceId) return null
  let query = createClient().from('instance_logs').select('instance_id,status:details->>status')
    .eq('site_id', turn.siteId).eq('log_type', 'user_action').eq('trusted_user_action', true)
    .eq('details->>prompt_source', 'assistant_route').eq('details->>request_id', turn.requestId)
  if (turn.instanceId) query = query.eq('instance_id', turn.instanceId)
  if (turn.actor) query = query.eq('user_id', turn.actor)
  const { data, error } = await query.abortSignal(signal).maybeSingle()
  return error ? null : data
}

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
  const observe = useCallback((requestId: string, at: number, status?: string) => {
    const current = latest.current
    if (current?.turn.requestId !== requestId || terminal.has(current.phase)) return
    const phase = status && terminal.has(status) ? status as Phase : status === 'running' ? 'running' : current.phase
    const quietSince = Math.max(current.quietSince, Math.min(at, Date.now()))
    if (phase !== current.phase || quietSince > current.quietSince) {
      publish({ ...current, phase, quietSince })
    }
  }, [publish])
  const clear = useCallback((requestId?: string) => {
    if (!requestId || latest.current?.turn.requestId === requestId) publish(null)
  }, [publish])
  // A retry key is only valid for its original authenticated destination.
  const retryForDraft = (message: string, activity: string) =>
    active && latest.current === active && active.phase === 'unknown' && actor && active.turn.actor === actor &&
    active.turn.instanceId === instanceId && matchesDraft(active.turn, message, activity) ? active.turn : null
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
    const fallback = active.phase === 'running' ? 'running' : 'unknown'
    const finish = (phase: Phase, foundInstance = active.foundInstance) => {
      if (controller.signal.aborted || latest.current !== active) return
      controller.abort(); clearTimeout(deadline)
      if (foundInstance) bindTurnInstance(active.turn, foundInstance)
      publish({ turn: active.turn, phase, quietSince: Date.now(), foundInstance, recoveredTerminal: terminal.has(phase) })
    }
    const timer = setTimeout(async () => {
      if (latest.current !== active) return
      deadline = setTimeout(() => finish(fallback), 15_000)
      const row = await readTurn(active.turn, controller.signal).catch(() => null)
      const status = row?.status
      finish(typeof status === 'string' && (status === 'running' || terminal.has(status)) ? status as Phase : fallback, row?.instance_id ?? undefined)
    }, Math.max(0, active.quietSince + TURN_IDLE_MS - Date.now()))
    return () => { controller.abort(); clearTimeout(timer); clearTimeout(deadline) }
  }, [active, publish])
  return { check: active, start, observe, finishStream, retryForDraft, guardDraft, clear }
}