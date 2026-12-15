import type { MessageContextOptions } from './assistant-message-context'
import { buildPendingWorkPayload, enqueuePendingWork } from './pending-work'

/** A pending insert belongs to the submitting view, even if another instance opens during preflight. */
export async function queueDraft(params: MessageContextOptions & {
  actor?: string; activity: string; instanceId: string; message: string
}, isCurrent: () => boolean) {
  try {
    const { context, systemPrompt, userId } = await buildPendingWorkPayload(params)
    if (!isCurrent() || (params.actor && userId !== params.actor)) return false
    return Boolean(await enqueuePendingWork({ instanceId: params.instanceId, siteId: params.siteId,
      message: params.message, activity: params.activity, context, systemPrompt, userId }))
  } catch {
    // Context, authentication, and the write itself can all fail before confirmation.
    return false
  }
}