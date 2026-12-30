import { createClient } from '@/lib/supabase/client'
import { withTimeout } from '@/app/services/request-timeout'
import type { OnStreamAccepted } from '@/app/services/api-event-stream'
import { getAssistantAdmissionFailure } from './assistant-admission-error'
import type { InstanceLog } from '../types'
import { canAutoStopUserAction, isTerminalAgentResponse, responseBelongsToAction } from './instance-log-lifecycle'

const RETRYABLE_STATUS = new Set([408, 429, 502, 503, 504])
export const USER_ACTION_DEDUPE_WINDOW_MS = 2 * 60 * 1000

export type ApiPostResult<T = any> = {
  success: boolean
  data?: T
  error?: { message: string; code?: string }
  status?: number
  retryable?: boolean
  execution_started?: boolean
  user_log_id?: string
  execution_status?: 'paused' | 'continuing' | 'unconfirmed'
}

export type PostWithRetryOptions = {
  instanceId?: string
  message?: string
  requestId?: string
  onAccepted?: OnStreamAccepted
  onEffortSupport?: (supported: boolean) => void
  canSend?: (actor: string | null) => boolean
}

export function isRetryableApiFailure(response: ApiPostResult): boolean {
  if (response.success) return false
  if (getAssistantAdmissionFailure(response)) return false
  if (response.retryable === false) return false
  if (response.status == null) return true
  if (RETRYABLE_STATUS.has(response.status)) return true
  return response.status >= 500
}

export function createRequestId(): string {
  const cryptoObj = globalThis.crypto
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState !== 'visible'
}

export function collapseDuplicateUserActions<T extends {
  log_type?: string
  message?: string | null
  created_at?: string
  details?: { request_id?: unknown } | null
}>(logs: T[]): T[] {
  const result: T[] = []
  for (const log of logs) {
    if (log.log_type !== 'user_action') {
      result.push(log)
      continue
    }

    const previous = result[result.length - 1]
    if (
      previous?.log_type === 'user_action' &&
      previous.message === log.message &&
      previous.created_at &&
      log.created_at
    ) {
      const previousRequest = previous.details?.request_id
      const currentRequest = log.details?.request_id
      if ((previousRequest || currentRequest) && previousRequest !== currentRequest) {
        result.push(log)
        continue
      }
      const delta = Math.abs(
        new Date(log.created_at).getTime() - new Date(previous.created_at).getTime()
      )
      if (delta <= USER_ACTION_DEDUPE_WINDOW_MS) continue
    }

    result.push(log)
  }
  return result
}

export async function hasAgentResponseForMessage(params: {
  instanceId: string
  message: string
  requestId?: string
}): Promise<boolean | null> {
  // Text is not a turn identity. Repeating a prompt must never reuse an old answer.
  if (!params.requestId) return false
  const supabase = createClient()

  const { data: userLogs, error: userError } = await supabase
    .from('instance_logs')
    .select('id, instance_id, created_at')
    .eq('instance_id', params.instanceId)
    .eq('log_type', 'user_action')
    .eq('message', params.message)
    .eq('details->>request_id', params.requestId)
    .order('created_at', { ascending: false })
    .limit(1)

  if (userError) {
    console.error('Failed to look up user message for retry skip:', userError)
    return null
  }

  const userLog = userLogs?.[0]
  if (!userLog?.created_at) return false

  const { data: laterTurns, error: laterError } = await supabase
    .from('instance_logs')
    .select('created_at')
    .eq('instance_id', params.instanceId)
    .eq('log_type', 'user_action')
    .gt('created_at', userLog.created_at)
    .order('created_at', { ascending: true })
    .limit(1)
  if (laterError) return null

  // Use the projected history: old tool calls can also have a raw log_type of
  // agent_action. Look past notices without fetching execution payloads.
  const action = { ...userLog, details: { request_id: params.requestId } }
  const limit = 20
  let query = supabase.from('instance_log_history').select('id, instance_id, log_type, created_at, message, tool_name, details')
    .eq('instance_id', params.instanceId).eq('log_type', 'agent_action')
    .or('details->>streaming.is.null,details->>streaming.eq.false')
    .gt('created_at', userLog.created_at)
  if (laterTurns?.[0]?.created_at) query = query.lt('created_at', laterTurns[0].created_at)
  const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit)
  if (error || !data) return null
  if (data.some((row: InstanceLog) => isTerminalAgentResponse(row) && responseBelongsToAction(row, action))) return true
  // Bounded recovery read. An incomplete window is neither success nor proof of failure.
  return data.length < limit ? false : null
}

function buildWorkflowDetails(
  extras: {
    requestId?: string
    activity?: string
    context?: unknown
    attachments?: unknown
    status?: 'running'
  },
  existing?: Record<string, unknown> | null
): Record<string, unknown> {
  return {
    ...(existing || {}),
    prompt_source: 'frontend',
    client_persisted: true,
    status: extras.status || existing?.status || 'running',
    request_type: extras.activity || existing?.request_type || 'ask',
    ...(extras.requestId ? { request_id: extras.requestId } : {}),
    ...(extras.context !== undefined ? { context: extras.context } : {}),
    ...(extras.attachments !== undefined ? { attachments: extras.attachments } : {}),
  }
}

export async function persistUserActionLog(params: {
  instanceId: string
  siteId: string
  userId?: string | null
  message: string
  requestId?: string
  activity?: string
  context?: unknown
  attachments?: unknown
  status?: 'running'
}): Promise<{ id: string } | null> {
  const supabase = createClient()

  if (params.requestId) {
    const { data: existing, error: lookupError } = await supabase
      .from('instance_logs')
      .select('id')
      .eq('instance_id', params.instanceId)
      .eq('log_type', 'user_action')
      .eq('details->>request_id', params.requestId)
      .limit(1)
    if (lookupError) return null
    if (existing?.[0]?.id) return { id: existing[0].id }
  }

  const { data, error } = await supabase
    .from('instance_logs')
    .insert([
      {
        log_type: 'user_action',
        level: 'info',
        message: params.message,
        details: buildWorkflowDetails(params),
        instance_id: params.instanceId,
        site_id: params.siteId,
        user_id: params.userId || null,
      }
    ])
    .select('id')
    .single()

  if (error || !data?.id) {
    console.error('Failed to persist user message:', error)
    return null
  }

  return { id: data.id }
}

export async function markUserLogWorkflowStatus(params: {
  logId: string
  status: 'running' | 'stopped' | 'cancelled'
  completionLog?: InstanceLog
}): Promise<boolean> {
  const supabase = createClient()
  const { data: userLog, error: lookupError } = await supabase
    .from('instance_logs')
    .select('id, instance_id, site_id, log_type, created_at, details')
    .eq('id', params.logId)
    .single()

  if (lookupError || !userLog?.id) {
    console.error('Failed to look up workflow log:', lookupError)
    return false
  }

  if (params.completionLog) {
    if (params.status !== 'stopped' || !canAutoStopUserAction(userLog as InstanceLog, params.completionLog)) return false
    // Never overwrite a cancellation, terminal checkpoint or ownership change
    // that arrived after this read. Legacy details are small (no recovery transcript).
    const { data: saved, error } = await supabase.from('instance_logs')
      .update({ details: { ...userLog.details, status: 'stopped' } })
      .eq('id', params.logId)
      .eq('instance_id', userLog.instance_id)
      .eq('log_type', 'user_action')
      .eq('details->>status', 'running')
      .eq('details', JSON.stringify(userLog.details))
      .select('id')
      .maybeSingle()
    return !error && saved?.id === params.logId
  }

  const { error } = await supabase
    .from('instance_logs')
    .update({
      details: {
        ...(userLog.details || {}),
        status: params.status,
      },
    })
    .eq('id', params.logId)

  if (error) {
    console.error('Failed to update workflow status:', error)
    return false
  }

  return true
}

export async function markRobotInstanceError(params: {
  instanceId: string
  siteId: string
  userId?: string | null
  errorMessage: string
}): Promise<boolean> {
  const supabase = createClient()
  const { error: updateError } = await supabase
    .from('remote_instances')
    .update({
      status: 'error',
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.instanceId)

  if (updateError) {
    console.error('Failed to mark robot as error:', updateError)
    return false
  }

  const { error: logError } = await supabase.from('instance_logs').insert([
    {
      log_type: 'error',
      level: 'error',
      message: `Failed after retries: ${params.errorMessage}`.slice(0, 2000),
      details: {
        error: params.errorMessage,
        source: 'frontend_retry_exhausted',
      },
      instance_id: params.instanceId,
      site_id: params.siteId,
      user_id: params.userId || null,
    }
  ])

  if (logError) {
    console.error('Failed to log robot error:', logError)
  }

  return true
}

export async function markRobotInstanceErrorIfUnanswered(params: {
  instanceId: string
  siteId: string
  userId?: string | null
  errorMessage: string
  message?: string
  requestId?: string
}): Promise<boolean> {
  if (params.message && await hasAgentResponseForMessage({
    instanceId: params.instanceId,
    message: params.message,
    requestId: params.requestId,
  }) !== false) return false
  return markRobotInstanceError(params)
}

async function skipIfAlreadyAnswered<T>(
  instanceId?: string,
  message?: string,
  requestId?: string,
): Promise<ApiPostResult<T> | null> {
  if (!instanceId || !message || !requestId) return null
  try {
    if (await withTimeout(
      hasAgentResponseForMessage({ instanceId, message, requestId }), 15_000,
      'Checking the current assistant response timed out.',
    )) {
      return { success: true, data: { alreadyAnswered: true } as T }
    }
  } catch {
    // No evidence either way. Do not turn a failed read into a second workflow.
  }
  return null
}

export async function postWithRetry<T = any>(
  endpoint: '/api/robots/instance/assistant' | '/api/workflow/promptRobot' | '/api/workflow/startRobot',
  payload: unknown,
  { instanceId, message, requestId, onAccepted, canSend, onEffortSupport }: PostWithRetryOptions = {}
): Promise<ApiPostResult<T>> {
  const { apiClient } = await import('@/app/services/api-client-service')
  if (endpoint === '/api/robots/instance/assistant') {
    // Only the admission transport can certify that the original POST was not forwarded.
    const response = onAccepted || canSend || onEffortSupport ? await apiClient.post<T>(endpoint, payload, { onAccepted, canSend, onEffortSupport })
      : await apiClient.post<T>(endpoint, payload)
    return response.success ? response : { ...response, retryable: false }
  }
  // These endpoints allocate a new Temporal workflow ID for every POST. An HTTP
  // timeout, 5xx or missing reply cannot prove the first workflow did not start.
  const response = await apiClient.post<T>(endpoint, payload, { timeout: 240_000, canSend })
  if (response.success) return response
  const unreadableResult = response.error?.code === 'API_RESPONSE_BODY_UNREADABLE'
    && (response.status === undefined || response.status < 400 || response.status >= 500 || RETRYABLE_STATUS.has(response.status))
  if (!unreadableResult && !isRetryableApiFailure(response)) return response
  return await skipIfAlreadyAnswered<T>(instanceId, message, requestId) ?? { ...response,
    retryable: false, error: { code: 'ROBOT_DISPATCH_UNCONFIRMED', message: 'The workflow may still be running. Check the robot activity before sending again.' } }
}
