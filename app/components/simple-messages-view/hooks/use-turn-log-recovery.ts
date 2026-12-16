import { useEffect, useRef } from 'react'
import type { InstanceLog } from '../types'
import { latestUserAction } from './instance-log-lifecycle'
import { turnScope } from './pending-turn-storage'
import { getTurnActivity } from './turn-activity'
import type { useTurnStatus } from './use-turn-status'

function toolOutcomeChanged(log: InstanceLog, previous: InstanceLog) {
  if (log.log_type !== 'tool_call' && log.log_type !== 'tool_result') return false
  const success = (row: InstanceLog) => row.details_deferred ? row.details?.tool_success : row.tool_result?.success
  const outcome = (row: InstanceLog) => row.details_deferred ? row.details?.operation_outcome : row.tool_result?.operation_outcome
  return success(log) !== success(previous) || outcome(log) !== outcome(previous)
    || (log.details_deferred && previous.details_deferred && (log.details?.has_result !== previous.details?.has_result
      || log.details?.tool_failed !== previous.details?.tool_failed))
}

/** Feed the idle clock from the existing timeline, not from a second live subscription. */
export function useTurnLogRecovery(logs: InstanceLog[], { check, start, observe }: ReturnType<typeof useTurnStatus>,
  actor: string | undefined, siteId: string | undefined, instanceId: string | undefined, reload: () => Promise<void>) {
  const tracked = check?.turn
  const lastLog = useRef<{ turn: typeof tracked; log: InstanceLog } | null>(null)
  useEffect(() => {
    if (!actor || !siteId || !instanceId) return
    if (check && ['waiting', 'running', 'unknown', 'unconfirmed'].includes(check.phase)) return
    // Opening an existing conversation need not have a send receipt in this tab.
    const action = latestUserAction(logs.filter(log => log.instance_id === instanceId && log.site_id === siteId))
    if (action?.trusted_user_action !== true || action.user_id !== actor || action.details?.status !== 'running' ||
      action.details?.prompt_source !== 'assistant_route' || action.details?.temp_message) return
    const requestId = action.details.request_id
    if (typeof requestId !== 'string' || !requestId || requestId === tracked?.requestId) return
    const turn = { scope: turnScope(actor, siteId, instanceId), actor, siteId, instanceId, requestId }
    const { at } = getTurnActivity(logs, turn)
    start({ ...turn, quietSince: Math.min(at || Date.now(), Date.now()) }, 'running')
  }, [logs, actor, siteId, instanceId, tracked, check, start])

  useEffect(() => {
    // Failed-run reconciliation has its own authenticated action read. Cached
    // timeline rows (including stale running rows) cannot supersede that receipt.
    if (!tracked || !check || !['waiting', 'running', 'unknown'].includes(check.phase)) { lastLog.current = null; return }
    const { at, status, log } = getTurnActivity(logs, tracked)
    const previous = lastLog.current
    // Text and tool results can update in place without changing the row's creation time.
    const edited = log && previous?.turn === tracked && log.id === previous.log.id &&
      (log.message !== previous.log.message || log.details?.streaming !== previous.log.details?.streaming ||
        toolOutcomeChanged(log, previous.log))
    if (log) lastLog.current = { turn: tracked, log }
    observe(tracked.requestId, edited ? Date.now() : at, status)
  }, [logs, tracked, check, observe])

  const lastReloaded = useRef<string | null>(null)
  useEffect(() => {
    // A pause may reach us before its Realtime notice, or Realtime may be offline.
    // Refresh the existing timeline once; do not post again or synthesize a second notice.
    if (!tracked || !(check?.phase === 'paused' || check?.recoveredTerminal) || lastReloaded.current === tracked.requestId) return
    lastReloaded.current = tracked.requestId
    void reload()
  }, [tracked, check?.phase, check?.recoveredTerminal, reload])
}