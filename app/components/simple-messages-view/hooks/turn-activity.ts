import { isPlaceholderAgentAction } from '../group-timeline-process'
import type { InstanceLog } from '../types'
import { isQueuedUserLog } from './command-queue'
import type { PendingTurn } from './pending-turn-storage'

type TurnActivity = { status?: string; at: number; log?: InstanceLog }

function timestamp(value: unknown): number {
  const ms = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(ms) && ms > 0 ? ms : 0
}

function isLocal(log: InstanceLog): boolean {
  return !log.id || /^(?:optimistic|temp|pending)-/.test(log.id) || !!log.details?.temp_message || !!log.details?.optimistic
}

function isBackground(log: InstanceLog): boolean {
  const d = log.details
  return !!(d?.plan_id || d?.step_id || d?.cron_id || d?.cron_job_id ||
    (typeof d?.event === 'string' && d.event.startsWith('cron_')) ||
    (typeof d?.source === 'string' && /^cron(?:_|$)/.test(d.source)))
}

function isCandidateAction(log: InstanceLog, turn: PendingTurn): boolean {
  return log.log_type === 'user_action' && log.details?.request_id === turn.requestId &&
    log.site_id === turn.siteId && !!log.instance_id && (!turn.instanceId || log.instance_id === turn.instanceId) &&
    (!turn.actor || log.user_id === turn.actor) && !isLocal(log) && !isQueuedUserLog(log) && !isBackground(log) &&
    log.trusted_user_action !== false && (log.details.prompt_source == null || log.details.prompt_source === 'assistant_route')
}

// Without an explicit link, log_type alone cannot distinguish a chat from other instance work.
function hasInteractiveShape(log: InstanceLog): boolean {
  const type = log.details?.response_type
  switch (log.log_type) {
    case 'agent_action': return type === 'assistant_step' || type === 'assistant_response' || log.details?.streaming === true
    case 'thinking': return type === 'reasoning' || type === 'reasoning_tokens_fallback' || log.details?.streaming === true
    case 'tool_call': return type === 'assistant_tool_call'
    case 'tool_result': return type === 'assistant_tool_result' || type === 'assistant_tool_call'
    default: return false
  }
}

/** Attribute existing rows only. Observing the same poll twice is not a new heartbeat. */
export function getTurnActivity(logs: InstanceLog[], turn: PendingTurn): TurnActivity {
  const activity: TurnActivity = { at: 0 }
  if (!turn.siteId || !turn.requestId || (!turn.actor && !turn.instanceId)) return activity

  let action: InstanceLog | undefined
  const visibleIds = new Set<string>()
  for (const log of logs) {
    visibleIds.add(log.id)
    if (!isCandidateAction(log, turn)) continue
    if (action && action.id !== log.id) return activity // Ambiguous scope, e.g. an as-yet unbound instance.
    action = log
  }

  const instance = turn.instanceId ?? action?.instance_id
  const actor = turn.actor ?? action?.user_id
  if (!instance) return activity
  const start = timestamp(action?.created_at)
  let end = Infinity
  if (action) {
    if (typeof action.details.status === 'string') activity.status = action.details.status
    for (const log of logs) {
      if (log.log_type !== 'user_action' || log.id === action.id || log.site_id !== turn.siteId ||
        log.instance_id !== instance || isLocal(log) || isQueuedUserLog(log)) continue
      // Any other actor can start the next turn in this shared instance.
      const time = timestamp(log.created_at)
      if (time >= start) end = Math.min(end, time)
    }
  }

  const attributed = action ? [action] : []
  const children = new Map<string, InstanceLog[]>()
  for (const log of logs) {
    if (log.log_type !== 'agent_action' && log.log_type !== 'thinking' &&
      log.log_type !== 'tool_call' && log.log_type !== 'tool_result') continue
    if (log.site_id !== turn.siteId || log.instance_id !== instance || !actor || log.user_id !== actor ||
      isLocal(log) || isBackground(log)) continue
    const time = timestamp(log.created_at)
    if (!time || time < start) continue
    const d = log.details
    const tagged = d?.request_id === turn.requestId
    if (d?.request_id != null && !tagged) continue
    const userLogId = d?.user_log_id ?? d?.user_message_log_id
    if (d?.user_message_log_id != null && userLogId !== d.user_message_log_id) continue
    // A matching request is sufficient if its user row paged out, but not if a visible row contradicts it.
    if (userLogId != null && (action ? userLogId !== action.id : visibleIds.has(userLogId))) continue

    if (log.parent_log_id && visibleIds.has(log.parent_log_id)) {
      // Tool and reasoning rows can point to an assistant step, not directly to the user action.
      // A visible parent belonging to another turn must not be bypassed by the time fallback.
      const siblings = children.get(log.parent_log_id)
      if (siblings) siblings.push(log)
      else children.set(log.parent_log_id, [log])
    } else if (tagged || (action && userLogId === action.id) ||
      (!log.parent_log_id && userLogId == null && start && time < end && hasInteractiveShape(log))) {
      attributed.push(log)
    }
  }

  // Iterative walk: independent of Realtime arrival order, O(rows) even for nested tool results.
  let newest = 0
  for (const log of attributed) {
    const linked = children.get(log.id)
    if (linked) {
      children.delete(log.id)
      for (const child of linked) attributed.push(child)
    }
    // A placeholder can link a real tool call without itself being assistant output.
    if (log.log_type === 'agent_action' && !log.details?.streaming &&
      (!log.message?.trim() || isPlaceholderAgentAction(log))) continue
    const created = timestamp(log.created_at)
    activity.at = Math.max(activity.at, created, timestamp(log.details?.last_activity_at))
    // Keep the newest row to observe, even if an older row has a newer persisted heartbeat.
    if (created > newest || (created === newest && (!activity.log || activity.log === action || log.id > activity.log.id))) {
      newest = created
      activity.log = log
    }
  }
  return activity
}