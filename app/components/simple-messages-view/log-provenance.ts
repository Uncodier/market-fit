import type { InstanceLog } from './types'

// Older writers used agent_action (and sometimes assistant_response) for host
// notices. Use their persisted provenance, not words or links in model prose.
const NOTICE_SOURCES = new Set(['assistant_recovery_pause', 'canvas_tool', 'record_trash_confirmation'])

// Old cron writers persisted one diagnostic per run. Filter before LIMIT so a
// long outage cannot bury the latest conversation under pages of hidden rows.
const cyclePrefixes = ['cloud-cycle-error:', 'cycle-error:', 'admission-error:']
export const visibleHistoryFilter = [
  'log_type.neq.error', 'details->>execution_mode.is.null', 'details->>execution_mode.neq.requirement',
  'details->>event_key.is.null',
  `and(${cyclePrefixes.map(prefix => `details->>event_key.not.like."${prefix}*"`).join(',')})`,
].join(',')

export function isCycleDiagnostic(log: InstanceLog): boolean {
  const key = log.details?.event_key
  return log.log_type === 'error' && isRequirementExecution(log) && typeof key === 'string'
    && cyclePrefixes.some(prefix => key.startsWith(prefix))
}

export function isOperationalNotice(log: InstanceLog): boolean {
  if (log.log_type === 'system' || log.log_type === 'error') return true
  if (log.log_type !== 'agent_action') return false
  const d = log.details
  return d?.response_type === 'operational_notice' || NOTICE_SOURCES.has(d?.source)
    || d?.event === 'credits_exhausted' || d?.type === 'media_delivery' || d?.kind === 'cycle_docs_digest'
    || (typeof d?.event_key === 'string' && d.event_key.startsWith('cloud-delivery:'))
}

export function isRequirementExecution(log: InstanceLog): boolean {
  // A conversational Ask can also reference a requirement_id.
  return log.details?.execution_mode === 'requirement'
}

export function isBackgroundExecution(log: InstanceLog): boolean {
  const d = log.details
  return isRequirementExecution(log) || !!(d?.plan_id || d?.step_id || d?.cron_id || d?.cron_job_id ||
    (typeof d?.event === 'string' && d.event.startsWith('cron_')) ||
    (typeof d?.source === 'string' && /^cron(?:_|$)/.test(d.source)))
}

export function isPlaceholderAgentAction(log: InstanceLog): boolean {
  if (log.log_type !== 'agent_action' || isOperationalNotice(log)) return false
  const msg = (log.message || '').trim()
  return msg.includes('placeholder response') || msg === 'Assistant step execution'
}

/** Display may begin during streaming, before the server finishes the turn. */
export function isAssistantProse(log: InstanceLog): boolean {
  if (log.log_type !== 'agent_action' || isOperationalNotice(log) || !log.message?.trim() || isPlaceholderAgentAction(log)) return false
  const d = log.details
  if (log.tool_name || log.toolName) return false
  if (isRequirementExecution(log)) return d.source === 'finish_task' && d.response_type === 'assistant_response'
  // Final receipts can report the number of tools used to produce the answer.
  if (d?.response_type == null || d.response_type === 'assistant_response') return true
  return d.response_type === 'assistant_step' && (d.total_tool_calls == null || d.total_tool_calls === 0)
}
