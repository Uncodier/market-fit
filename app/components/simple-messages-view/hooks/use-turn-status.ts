import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { bindTurnInstance, forgetTurn, matchesDraft, restoreTurn, type PendingTurn as Turn } from './pending-turn-storage'

type Phase = 'checking' | 'running' | 'unknown' | 'completed' | 'failed' | 'paused' | 'stopped' | 'cancelled'
type Check = { turn: Turn; phase: Phase; foundInstance?: string; observedRunning?: boolean }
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
  const start = useCallback((turn: Turn) => publish({ turn, phase: 'checking' }), [publish])
  const settle = useCallback((requestId: string, status: string) => {
    const current = latest.current
    if (current?.turn.requestId === requestId && terminal.has(status) && current.phase !== status) {
      publish({ ...current, phase: status as Phase })
    }
  }, [publish])
  const recheck = () => { if (active && active.phase !== 'checking') publish({ ...active, phase: 'checking', observedRunning: active.phase === 'running' }) }
  // A retry key is only valid for its original authenticated destination.
  const retryForDraft = (message: string, activity: string) =>
    active && latest.current === active && active.phase === 'unknown' && actor && active.turn.actor === actor &&
    active.turn.instanceId === instanceId && matchesDraft(active.turn, message, activity) ? active.turn : null
  const guardDraft = (message: string, activity: string) => {
    if (active && !terminal.has(active.phase) && matchesDraft(active.turn, message, activity)) { recheck(); return true }
    const saved = restoreTurn(actor, siteId, instanceId, { message, activity })
    if (!saved) return false
    start(saved)
    return true
  }

  useLayoutEffect(() => {
    const saved = restoreTurn(actor, siteId, instanceId)
    publish(saved ? { turn: saved, phase: 'checking' } : null)
  }, [scope, actor, siteId, instanceId, publish])
  useEffect(() => {
    if (!active || active.phase !== 'checking') return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let running = !!active.observedRunning
    let foundInstance = active.foundInstance
    let attempts = 0
    const finish = (phase: Phase) => {
      if (controller.signal.aborted || latest.current !== active) return
      controller.abort()
      clearTimeout(timer)
      clearTimeout(deadline)
      publish({ turn: active.turn, phase, foundInstance })
    }
    // Wall-clock exit is independent of whether the SDK ever settles its promise.
    const deadline = setTimeout(() => finish(running ? 'running' : 'unknown'), 15_000)
    const read = async () => {
      attempts++
      const row = await readTurn(active.turn, controller.signal).catch(() => null)
      if (controller.signal.aborted || latest.current !== active) return
      const status = row?.status
      if (typeof row?.instance_id === 'string') {
        foundInstance = row.instance_id
        bindTurnInstance(active.turn, row.instance_id)
      }
      if (typeof status === 'string' && terminal.has(status)) return finish(status as Phase)
      if (status === 'running') running = true
      if (attempts === 4) return finish(running ? 'running' : 'unknown')
      timer = setTimeout(read, 3000)
    }
    void read()
    return () => { controller.abort(); clearTimeout(timer); clearTimeout(deadline) }
  }, [active, publish])
  return { check: active, start, settle, recheck, retryForDraft, guardDraft, clear: () => publish(null) }
}