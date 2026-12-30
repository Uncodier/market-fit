import { createClient } from '@/lib/supabase/client'
import { effortField, type ReasoningEffort } from '@/lib/robots/ask-effort'
import { withTimeout } from '@/app/services/request-timeout'
import { prepareAssistantContext, type MessageContextOptions } from './assistant-message-context'
import { getSystemPromptForActivity } from '../utils'

export type PendingWorkStatus = 'pending' | 'claimed' | 'sent' | 'cancelled'

export interface PendingWorkRow {
  id: string
  instance_id: string
  site_id: string
  user_id?: string | null
  message: string
  activity: string
  status: PendingWorkStatus
  reasoning_effort?: ReasoningEffort | null
  created_at: string
}

export type PreparedContext = Awaited<ReturnType<typeof prepareAssistantContext>>

export async function buildPendingWorkPayload(params: MessageContextOptions & { activity: string; prepared?: PreparedContext }):
  Promise<{ context: Record<string, unknown>; systemPrompt: string; userId?: string }> {
  const { context, expectedResults, records } = params.prepared ?? await prepareAssistantContext(params.activity, params)
  context.expected_results_amount = expectedResults
  context.record_diagrams = (records ?? [])
    .filter((record) => record.diagram)
    .map((record) => ({
      record_id: record.id,
      diagram: record.diagram,
    }))

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  return {
    context,
    systemPrompt: getSystemPromptForActivity(params.activity, {
      imageParameters: params.imageParameters,
      videoParameters: params.videoParameters,
      audioParameters: params.audioParameters,
    }),
    userId: user?.id,
  }
}

export async function enqueuePendingWork(params: {
  id?: string
  instanceId: string
  siteId: string
  userId?: string | null
  message: string
  activity: string
  context?: Record<string, unknown>
  systemPrompt?: string | null
  reasoningEffort?: ReasoningEffort
}): Promise<{ id: string } | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('instance_pending_work')
    .insert({
      ...(params.id && { id: params.id }),
      instance_id: params.instanceId,
      site_id: params.siteId,
      user_id: params.userId || null,
      message: params.message,
      activity: params.activity || 'ask',
      ...effortField(params.activity, params.reasoningEffort),
      context: params.context || {},
      system_prompt: params.systemPrompt || null,
      status: 'pending',
    })
    .select('id')
    .single()

  if (error || !data?.id || (params.id && data.id !== params.id)) {
    console.error('Failed to enqueue pending work:', error)
    return null
  }

  return { id: data.id }
}

export async function cancelPendingWork(pendingId: string): Promise<boolean> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('instance_pending_work')
    .update({ status: 'cancelled' })
    .eq('id', pendingId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()

  if (error || !data?.id) {
    console.error('Failed to cancel pending work:', error)
    return false
  }

  return true
}

export async function updatePendingWork(pendingId: string, message: string): Promise<boolean> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('instance_pending_work')
    .update({ message })
    .eq('id', pendingId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()

  if (error || !data?.id) {
    console.error('Failed to update pending work:', error)
    return false
  }
  return true
}

type QueueScope = { instanceId: string; siteId: string; actor: string }

/** The first page of history can omit the running action. Read only the fields
 * needed to identify it, never the private recovery checkpoint. The API checks
 * ownership, interruption safety and revision again before making any change. */
export async function readQueueBlocker({ instanceId, siteId, actor }: QueueScope) {
  const controller = new AbortController()
  try {
    const query = createClient().from('instance_logs')
      .select('id,user_id,message,source:details->>prompt_source,mode:details->>execution_mode')
      .eq('instance_id', instanceId).eq('site_id', siteId).eq('log_type', 'user_action')
      .eq('trusted_user_action', true).eq('details->>status', 'running').abortSignal(controller.signal).limit(2)
    const { data, error } = await withTimeout<{ data: unknown; error: unknown }>(query, 10_000, 'Checking the active command timed out.')
    if (error || !Array.isArray(data)) throw new Error('Could not verify the current command.')
    if (!data.length) return { state: 'idle' } as const
    const row = data[0]
    if (data.length !== 1 || typeof row?.id !== 'string' || !row.id || row.user_id !== actor || row.source !== 'assistant_route' ||
      row.mode !== 'direct') {
      return { state: 'busy' } as const
    }
    return { state: 'confirm', id: row.id as string, message: String(row.message ?? '') } as const
  } finally { controller.abort() }
}

export async function sendPendingWorkNow(params: {
  pendingId: string; instanceId: string; userLogId?: string
  canSend: (actor: string | null) => boolean
}): Promise<{ success: true } | { success: false; error: string }> {
  const { apiClient } = await import('@/app/services/api-client-service')
  const response = await apiClient.post('/api/robots/instance/pending-work/send-now', {
    pending_id: params.pendingId,
    instance_id: params.instanceId,
    ...(params.userLogId && { user_log_id: params.userLogId }),
  }, { canSend: params.canSend, timeout: 65_000 })
  if (response.success && response.data?.pending_id === params.pendingId &&
    response.data?.cancelled_log_id === (params.userLogId ?? null)) return { success: true }
  return { success: false, error: response.error?.message || 'Send not confirmed. Check the queue and conversation before trying again.' }
}
