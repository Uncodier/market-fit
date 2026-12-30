import type { MessageContextOptions } from './assistant-message-context'
import { withTimeout } from '@/app/services/request-timeout'
import { INTERACTIVE_READ_TIMEOUT_MS } from '@/lib/http/interactive-read-policy'
import { buildPendingWorkPayload, enqueuePendingWork, type PreparedContext } from './pending-work'
import { createClient } from '@/lib/supabase/client'
import { queueDraftKey, reserveQueueWrite } from './queue-receipt'
import { effortField, type ReasoningEffort } from '@/lib/robots/ask-effort'

async function lookup(id: string, instance: string, site: string, actor: string, activity: string, message: string, effort?: ReasoningEffort) {
  const query = createClient().from('instance_pending_work').select(effort ? 'id,status,message,activity,reasoning_effort' : 'id,status,message,activity')
    .eq('id', id).eq('instance_id', instance).eq('site_id', site).eq('user_id', actor).eq('actor_verified', true).maybeSingle()
  const { data, error } = await withTimeout<{ data: { id: string; message: string; status: string; activity: string; reasoning_effort?: string } | null; error: unknown }>(
    query, 10_000, 'Queue confirmation timed out.')
  if (error) throw Error('Queue confirmation unavailable')
  if (!data) return false
  if (data.id !== id || data.message !== message || data.activity !== activity || (effort && data.reasoning_effort !== effort) || !['pending', 'claimed', 'sent'].includes(data.status)) {
    throw Error('Queue entry changed')
  }
  return true
}

/** A pending insert belongs to the submitting view, even if another instance opens during preflight. */
export async function queueDraft(params: MessageContextOptions & {
  actor?: string; activity: string; instanceId: string; message: string; prepared?: PreparedContext
  reasoningEffort?: ReasoningEffort
}, isCurrent: () => boolean) {
  try {
    const { context, systemPrompt, userId } = await withTimeout(buildPendingWorkPayload(params),
      INTERACTIVE_READ_TIMEOUT_MS, 'Preparing the queued command timed out.')
    if (!isCurrent() || (params.actor && userId !== params.actor)) return false
    const { instanceId, siteId, activity, message } = params
    const draft = queueDraftKey(params.actor, siteId, instanceId, activity, message)
    const effort = params.hostScreen ? undefined : effortField(activity, params.reasoningEffort).reasoning_effort
    const receipt = reserveQueueWrite(draft, [userId, params.selectedContext, params.hostScreen, systemPrompt,
      context?.parameters, context?.expected_results_amount, ...(effort ? [effort] : [])])
    if (!receipt) return false
    let confirmed = false
    const verify = () => userId && lookup(receipt.id, instanceId, siteId, userId, activity, message, effort)
    try {
      if (receipt.retry && await verify()) {
        confirmed = true
        return true
      }
      if (!isCurrent()) return false
      const saved = await withTimeout(enqueuePendingWork({ id: receipt.id, instanceId, siteId, message, activity,
        context, systemPrompt, userId, reasoningEffort: effort }), 20_000, 'Queue write timed out.').catch(() => null)
      confirmed = Boolean(saved || await verify())
      return confirmed
    } finally { receipt.release(confirmed && isCurrent()) }
  } catch {
    // Context, authentication, and the write itself can all fail before confirmation.
    return false
  }
}