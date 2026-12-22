import { cloudToolDeliverables } from '@/app/robots/cloud-tool-deliverables'
import type { InstanceLog } from './types'

type RawLog = InstanceLog & { tool_call_id?: string; is_error?: boolean; duration_ms?: number }
type JsonObject = Record<string, unknown>
const WRAPPERS = new Set(['tools', 'tool_lookup', 'use_composio_tools', 'skill_lookup'])
const PRIVATE_ACTIONS = new Set(['call', 'describe', 'get', 'list', 'search'])
const PRIVATE_KEYS = ['private_arguments', 'tool_origin', 'connector_cursor', 'connector_id', 'catalog_query']
const sessionId = /^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$/
const CONTROL_KEYS = ['request_id', 'user_log_id', 'user_message_log_id', 'response_type', 'status', 'plan_id',
  'step_id', 'requirement_id', 'cron_id', 'cron_job_id', 'event', 'source', 'last_activity_at',
  'tool_sequence_number', 'total_tool_calls', 'streaming', 'optimistic', 'temp_message']

function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined
}

function identifier(value: unknown) {
  return typeof value === 'string' && value.length <= 96 && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(value) ? value : undefined
}

function origin(value: unknown) {
  if (typeof value !== 'string') return undefined
  if (/^\s*connector\s*:/i.test(value)) return 'provider'
  if (/^\s*report\s*:/i.test(value)) return 'makinari_report'
  if (/^\s*hr_/i.test(value)) return 'hr'
}

function hasKeys(value: JsonObject | undefined, keys: string[]) {
  return value != null && keys.some(key => Object.hasOwn(value, key))
}

// Match PostgreSQL's octet (rather than JS code-unit) cap without encoding
// or copying an unbounded flattened message.
function withinBytes(value: string, limit: number) {
  if (value.length > limit) return false
  if (value.length * 3 <= limit) return true
  return new Blob([value]).size <= limit
}

function privateInventory(value: unknown) {
  if (value === undefined) return false
  return !Array.isArray(value) || value.length > 512 || value.some(item => {
    const descriptor = object(item)
    return !descriptor || origin(descriptor.name) || hasKeys(descriptor, ['connector_id', 'account_label', 'tool_origin'])
  })
}

function hasResult(value: unknown) {
  if (value == null) return false
  if (!object(value)) return true
  // Don't allocate a list of keys (a tool can return a large dictionary).
  for (const key in value as JsonObject) if (Object.hasOwn(value as JsonObject, key)) return true
  return false
}

function toolSummary(log: RawLog, name: string | undefined, directOrigin: ReturnType<typeof origin>, header: string) {
  const meta = object(log.details)
  const args = object(log.tool_args)
  const result = log.tool_result ?? log.tool_results
  const fields = object(result)
  const payload = hasKeys(fields, ['output']) ? fields?.output : result
  const output = object(payload)
  let action = args?.action ?? meta?.action ?? /(?:^|[:,]\s*)action=["']?([A-Za-z_][A-Za-z0-9_.-]{0,95})["']?(?:,|$)/.exec(header)?.[1]
  const wrapper = name !== undefined && WRAPPERS.has(name)
  let privateOrigin = directOrigin
  let isPrivate = Boolean(directOrigin || meta?.private_arguments === true || args?.private_arguments === true
    || fields?.private_arguments === true || output?.private_arguments === true)
  let target: unknown
  if (wrapper) {
    target = args?.name ?? meta?.name ?? output?.name ?? fields?.name
      ?? /(?:^|[:,]\s*)name=["']?([A-Za-z_][A-Za-z0-9_.-]{0,95})["']?(?:,|$)/.exec(header)?.[1]
    const headerOrigin = /\b(?:name|query|action_name)=\s*["']?((?:connector|report)\s*:|hr_)/i.exec(header)?.[1]
    privateOrigin = directOrigin ?? origin(target) ?? origin(args?.action_name) ?? origin(object(args?.args)?.action_name)
      ?? origin(output?.name) ?? (action === 'search' || action === 'list' ? origin(args?.query) : undefined) ?? origin(headerOrigin)
      ?? (args?.category === 'hr' ? 'hr' : undefined)
      ?? (args?.tool_origin === 'provider' || args?.tool_origin === 'makinari_report' || args?.tool_origin === 'hr' ? args.tool_origin : undefined)
    const capabilities = object(output?.connector_capabilities)?.capabilities
    isPrivate ||= Boolean(privateOrigin || name === 'use_composio_tools' || target === 'use_composio_tools'
      || (!hasResult(args) && !withinBytes(log.message ?? '', 4096))
      || (log.tool_args != null && !args) || (hasKeys(args, ['name']) && typeof args?.name !== 'string')
      || typeof result === 'string' || (!output && (action === 'get' || action === 'search' || action === 'list'))
      || (typeof payload === 'string' && target == null)
      || hasKeys(args, PRIVATE_KEYS) || hasKeys(fields, ['connector_id', 'tool_origin'])
      || hasKeys(output, ['connector_id', 'tool_origin']) || output?.connector_next_cursor != null
      || (hasKeys(output, ['connector_status']) && !hasKeys(output, ['query']))
      || /\b(?:private_arguments|tool_origin|connector_cursor|connector_id|catalog_query)=/i.test(header)
      || (capabilities !== undefined && (!Array.isArray(capabilities) || capabilities.length > 0)) || privateInventory(output?.tools))
  }
  if (isPrivate) action = directOrigin || action === 'execute' ? 'call' : typeof action === 'string' && PRIVATE_ACTIONS.has(action) ? action : undefined

  const summary: JsonObject = { has_result: hasResult(result) }
  if (meta?.execution_mode === 'requirement') {
    summary.execution_mode = 'requirement'
    if (typeof meta.session_id === 'string' && sessionId.test(meta.session_id)) summary.session_id = meta.session_id
    if (typeof meta.run_id === 'string' && meta.run_id.startsWith('agent-cron-') && sessionId.test(meta.run_id.slice(11))) summary.run_id = meta.run_id
    const generation = meta.execution_generation
    if (typeof generation === 'number' && Number.isInteger(generation) && generation >= 0 && generation < 1e9) summary.execution_generation = generation
    if (typeof log.tool_call_id === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(log.tool_call_id)) summary.tool_call_id = log.tool_call_id
  }
  if (isPrivate) summary.private_arguments = true
  if (privateOrigin) summary.tool_origin = privateOrigin
  if (identifier(action)) summary.action = action
  if (wrapper && !isPrivate && identifier(target)) summary.name = target
  if (Number.isInteger(log.duration_ms)) summary.duration_ms = log.duration_ms
  if (typeof fields?.success === 'boolean') summary.tool_success = fields.success
  if (log.is_error === true || fields?.success === false || fields?.operation_outcome === 'failed'
    || (fields?.error != null && fields.error !== false && fields.error !== '')) summary.tool_failed = true
  if (fields?.operation_outcome === 'passed' || fields?.operation_outcome === 'failed' || fields?.operation_outcome === 'unknown') {
    summary.operation_outcome = fields.operation_outcome
  }
  for (const key of CONTROL_KEYS) {
    const value = meta?.[key]
    if ((typeof value === 'string' && value.length <= 158 && withinBytes(JSON.stringify(value), 160))
      || typeof value === 'boolean' || typeof value === 'number') summary[key] = value
  }
  return summary
}

/** Raw Postgres events, live snapshots and demo rows enter history through this projection.
 * Keep in sync with instance_log_history. Never spread the input row or serialize its payloads. */
export function summarizeInstanceLog(log: RawLog): InstanceLog {
  const { id, instance_id, site_id, user_id, trusted_user_action, created_at, level, parent_log_id } = log
  let kind = log.log_type ?? log.logType
  const named = (log.tool_name || log.toolName)?.trim()
  if (!['tool_call', 'tool_result', 'user_action', 'user_message'].includes(kind)) {
    if (log.details?.response_type === 'assistant_tool_result') kind = 'tool_result'
    else if (named || log.tool_call_id?.trim() || log.details?.response_type === 'assistant_tool_call') kind = 'tool_call'
  }
  const base = { id, instance_id, site_id, user_id, trusted_user_action, created_at, level, parent_log_id, log_type: kind }
  if (kind !== 'tool_call' && kind !== 'tool_result') {
    const details = kind === 'user_action' && hasKeys(object(log.details), ['assistant_recovery'])
      ? { ...log.details, assistant_recovery: true } : log.details
    return { ...base, details, message: log.message, tool_name: log.tool_name, details_deferred: false }
  }

  const header = (log.message ?? '').slice(0, 4096)
  const rawName = named || (typeof log.details?.tool_name === 'string' ? log.details.tool_name : undefined)
  const name = rawName ?? /^([A-Za-z_][A-Za-z0-9_.-]{0,95}):/.exec(header)?.[1]
  const directOrigin = origin(rawName ?? header)
  const details = toolSummary(log, name, directOrigin, header)
  let message = ''
  if (name?.toLowerCase() === 'structured_output' && (log.tool_args?.event ?? /\bevent=([a-z_]+)/.exec(header)?.[1]) === 'step_completed') {
    const step = log.tool_args?.step
    const n = (typeof step === 'number' || typeof step === 'string') && /^\d{1,9}$/.test(String(step))
      ? String(step) : /\bstep=(\d{1,9})\b/.exec(header)?.[1]
    message = n ? `event=step_completed step=${n}` : 'event=step_completed'
  }
  const summary: InstanceLog = { ...base, tool_name: directOrigin ? 'tools' : identifier(name), message, details, details_deferred: true }
  if (!details.private_arguments && log.is_error !== true && site_id && instance_id) {
    const [file] = cloudToolDeliverables([log], instance_id, site_id)
    if (file) summary.file_receipt = { instance_id, file_id: file.fileId, version: file.version,
      archive_url: file.url, ...(file.name && { name: file.name.slice(0, 512) }) }
  }
  return summary
}