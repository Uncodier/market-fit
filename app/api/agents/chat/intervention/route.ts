import { z } from 'zod'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { userCanOnSite } from '@/lib/permissions/site-access'
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { chatBackendUrl, isSameOriginChatRequest } from '../proxy-security'
import { conversationChannel, VOICE_LEAD_REQUIRED } from '@/lib/chat/conversation-routing'
import { getVoiceCallBlock } from '@/lib/chat/voice-call-eligibility'
import { isSocialCommentMetadata } from '@/lib/chat/social-comment-context'
import { validateCommentReplyTarget } from './comment-reply-preflight'
import { newLeadMessageSchema, newSupplierMessageSchema } from '@/lib/chat/new-lead-message'
import { createOutboundConversation } from './new-lead-conversation'
import { copyTestSchema } from '@/app/copywriting/template-model'
import { admitCopyTest, copyTestMessage } from './copy-test'
import { isDeliveryRetryBlocked, isChatResponseFormat, requestedResponseFormat, supportsAudioResponse } from '@/lib/chat/response-format'

export const maxDuration = 120
const PATH = '/api/agents/chat/intervention'
const uuid = z.string().uuid()
const inputSchema = z.object({
  conversationId: uuid.optional(),
  conversation_id: uuid.optional(),
  site_id: uuid,
  message: z.string().trim().max(20_000),
  message_id: uuid.optional(),
  reply_to_message_id: uuid.optional(),
  response_format: z.enum(['text', 'audio']).optional(),
  new_lead_message: newLeadMessageSchema.optional(),
  new_supplier_message: newSupplierMessageSchema.optional(),
  copy_test: copyTestSchema.optional(),
}).refine(input => !(input.new_lead_message && input.new_supplier_message))
  .refine(input => !input.copy_test || (!input.new_lead_message && !input.new_supplier_message && !input.message))
  .refine(input => input.new_lead_message || input.new_supplier_message || input.copy_test
  ? !input.conversationId && !input.conversation_id && !input.message_id && !input.reply_to_message_id && input.response_format !== 'audio'
  : Boolean(input.conversationId || input.conversation_id))
  .refine(input => Boolean(input.message || input.new_lead_message?.asset_id || input.new_supplier_message?.asset_id || input.copy_test))
  .refine(input => !input.conversationId || !input.conversation_id || input.conversationId === input.conversation_id)

// Only lifecycle evidence crosses the proxy, never provider payloads or database errors.
const receiptState = z.enum(['creating', 'submitting', 'pending', 'ready', 'preparing', 'preparation_failed',
  'dispatching', 'attempting', 'accepted', 'queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'rejected', 'unknown']).catch('unknown')
const receipt = z.object({ state: receiptState.optional(), delivery_status: receiptState.optional() }).nullish()
const deliveryMetadata = z.object({
  dispatch_owner: z.literal('chat_intervention').optional(),
  status: z.enum(['unverified', 'accepted', 'pending', 'sending', 'queued', 'sent', 'delivered', 'failed', 'placement_unknown', 'needs_reconciliation']).optional(),
  command_status: z.enum(['pending', 'failed', 'success']).optional(),
  needs_reconciliation: z.boolean().optional(),
  voice_mode: z.literal('agent_call').optional(),
  call_status: z.enum(['placing', 'queued', 'ringing', 'in_progress', 'completed', 'failed', 'busy', 'no_answer', 'canceled', 'cancelled', 'placement_unknown']).optional(),
  audio_delivery: receipt, template_delivery: receipt, whatsapp_text_delivery: receipt,
  comment_delivery_status: receiptState.optional(),
}).nullish()
const responseSchema = z.object({
  success: z.boolean(),
  execution_started: z.boolean().optional(),
  data: z.object({
    execution_started: z.boolean().optional(),
    conversation_id: uuid.optional(),
    message_id: uuid.optional(),
    message: z.object({ message_id: uuid, custom_data: deliveryMetadata }).optional(),
    channel_send: z.object({
      success: z.boolean().optional(),
      method: z.string().max(80).optional(),
      workflowId: z.string().max(300).optional(),
      workflow_id: z.string().max(300).optional(),
      workflowRunId: z.string().max(300).optional(),
      run_id: z.string().max(300).optional(),
      callId: z.string().max(300).optional(),
      delivery_status: z.string().max(80).optional(),
    }).optional(),
  }).optional(),
  message_id: uuid.optional(),
  conversation_id: uuid.optional(),
  error: z.object({ code: z.string().max(100).optional() }).optional(),
})

function failure(message: string, status: number, preflightCode?: string) {
  return Response.json({
    success: false, error: { message, ...(preflightCode ? { code: preflightCode } : {}) },
    ...(preflightCode ? { execution_started: false } : {}),
  }, {
    status, headers: { 'Cache-Control': 'no-store, private' },
  })
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginChatRequest(request)) {
    return failure('Origin not allowed', 403)
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return failure('JSON content type required', 415)
  }

  let input: z.infer<typeof inputSchema>
  try {
    input = inputSchema.parse(JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 256_000))))
  } catch (error) {
    return failure('Invalid intervention request', error instanceof RequestBodyTooLargeError ? 413 : 400)
  }

  const access = await requireSiteAccess(request, input.site_id)
  if (access.error) return access.error
  if (!await userCanOnSite(access.supabase, input.site_id, input.message_id ? 'update' : 'insert')) {
    return failure('You do not have permission to send messages in this site.', 403)
  }
  const test = input.copy_test ? copyTestMessage(input.copy_test) : undefined
  const newDraft = input.new_lead_message ?? input.new_supplier_message ?? test?.recipient
  if (input.new_supplier_message && (!['owner', 'admin', 'collaborator'].includes(access.role) ||
      /(?:^|;\s*)market_fit_demo_site_id=/.test(request.headers.get('cookie') ?? ''))) {
    return failure('You do not have permission to message suppliers in this site.', 403, 'SUPPLIER_ACCESS_DENIED')
  }
  const { data: { session }, error: sessionError } = await access.supabase.auth.getSession()
  const target = chatBackendUrl(request, PATH)
  // Avoid creating a new conversation when dispatch is known to be unavailable.
  if (newDraft && (sessionError || !session?.access_token || session.user?.id !== access.userId)) {
    return failure('Please sign in again to send messages.', 401, 'INVALID_SESSION')
  }
  if (newDraft && !target) return failure('Intervention API is not configured', 503, 'BACKEND_UNAVAILABLE')
  if (input.copy_test) {
    const status = await admitCopyTest(access, input.site_id, input.copy_test).catch(() => 503)
    if (status !== 200) return failure('Copy test could not start', status, 'COPY_TEST_NOT_ADMITTED')
  }

  let conversation
  let media
  if (newDraft) {
    const result = await createOutboundConversation(access, input.site_id, newDraft)
    if (result.error) return failure(result.error, result.status, 'OUTBOUND_CONVERSATION_UNAVAILABLE')
    conversation = result.conversation
    media = result.media
  } else {
    const result = await access.supabase.from('conversations')
      .select('id, site_id, agent_id, lead_id, visitor_id, channel, custom_data')
      .eq('id', input.conversationId || input.conversation_id!).eq('site_id', input.site_id).maybeSingle()
    if (result.error) return failure('Unable to verify conversation access', 503)
    conversation = result.data
  }
  if (!conversation) return failure('Conversation not found', 404)
  if (conversationChannel(conversation) === 'voice' && !conversation.lead_id) {
    return failure(VOICE_LEAD_REQUIRED, 409, 'VOICE_LEAD_REQUIRED')
  }

  let message = test?.message ?? input.message
  let responseFormat = test ? 'text' as const : input.response_format
  let replyToMessageId = input.reply_to_message_id
  if (input.message_id) {
    const { data: saved, error } = await access.supabase.from('messages')
      .select('content, custom_data').eq('id', input.message_id)
      .eq('conversation_id', conversation.id).eq('user_id', access.userId)
      .eq('role', 'team_member').maybeSingle()
    if (error) return failure('Unable to verify the saved message', 503)
    if (!saved) return failure('Saved message not found', 404)
    const state = saved.custom_data as Record<string, unknown> | null
    if (isDeliveryRetryBlocked(state) ||
      (state?.command_status !== 'failed' && state?.status !== 'failed')) {
      return failure('This message cannot be retried while delivery is active or unconfirmed', 409)
    }
    message = saved.content
    // Retry the persisted format, never the composer's current selection.
    const savedFormat = requestedResponseFormat(state)
    if (savedFormat !== undefined && !isChatResponseFormat(savedFormat)) {
      return failure('The saved response format is invalid.', 409, 'RESPONSE_FORMAT_INVALID')
    }
    if (input.response_format !== undefined && input.response_format !== savedFormat) {
      return failure('A retry must use the original response format.', 409, 'RESPONSE_FORMAT_MISMATCH')
    }
    responseFormat = savedFormat
    // Retries cannot retarget a saved public reply to another comment.
    replyToMessageId = typeof state?.reply_to_message_id === 'string' ? state.reply_to_message_id : undefined
    if (input.reply_to_message_id && input.reply_to_message_id !== replyToMessageId) {
      return failure('A retry must use the original comment.', 409, 'COMMENT_REPLY_TARGET_MISMATCH')
    }
  }

  const isComment = isSocialCommentMetadata(conversation.custom_data)
  if (responseFormat === 'audio' && (isComment || !supportsAudioResponse(conversationChannel(conversation)))) {
    return failure('Audio responses are only supported on WhatsApp, Telegram, and Messenger.', 400, 'RESPONSE_FORMAT_UNSUPPORTED')
  }
  if (isComment || replyToMessageId) {
    if (!replyToMessageId || !uuid.safeParse(replyToMessageId).success) {
      return failure('Select the comment you want to reply to.', 409, 'COMMENT_REPLY_TARGET_REQUIRED')
    }
    const { data: targetComment, error } = await access.supabase.from('messages')
      .select('role, custom_data').eq('id', replyToMessageId)
      .eq('conversation_id', conversation.id).maybeSingle()
    if (error) return failure('Unable to verify the selected comment. No reply sent.', 503, 'COMMENT_REPLY_UNAVAILABLE')
    if (!validateCommentReplyTarget(conversation, targetComment)) {
      return failure('The selected comment is unavailable or does not belong to this thread.', 409, 'COMMENT_REPLY_TARGET_INVALID')
    }
  }

  if (conversationChannel(conversation) === 'voice') {
    // Read current eligibility under RLS; never accept client-provided phone or call preferences.
    const { data: lead, error } = await access.supabase.from('leads')
      .select('id, phone, do_not_call, voice_call_consent_status')
      .eq('id', conversation.lead_id).eq('site_id', conversation.site_id).maybeSingle()
    if (error) return failure('Unable to verify call eligibility. No call started. Try again later.', 503, 'VOICE_ELIGIBILITY_UNAVAILABLE')
    const blocked = getVoiceCallBlock(lead)
    if (blocked) return failure(blocked.message, blocked.status, blocked.code)
  }

  if (sessionError || !session?.access_token || session.user?.id !== access.userId) {
    return failure('Please sign in again to send messages.', 401)
  }
  if (!target) return failure('Intervention API is not configured', 503)

  const unconfirmed = () => newDraft
    ? Response.json({ success: false, conversation_id: conversation.id,
      error: { message: 'Delivery could not be confirmed. Check the conversation before retrying.' } },
    { status: 502, headers: { 'Cache-Control': 'no-store, private' } })
    : failure('Delivery could not be confirmed. Check the conversation before retrying.', 502)

  try {
    const upstream = await fetch(target, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        conversationId: conversation.id, conversation_id: conversation.id,
        site_id: conversation.site_id, user_id: access.userId,
        agentId: conversation.agent_id || undefined,
        lead_id: conversation.lead_id || undefined, visitor_id: conversation.visitor_id || undefined,
        message, message_id: input.message_id,
        conversation_title: newDraft?.subject,
        ...media,
        reply_to_message_id: replyToMessageId,
        response_format: responseFormat,
      }),
      cache: 'no-store', redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(110_000)]),
    })
    if (!upstream.headers.get('content-type')?.includes('application/json')) {
      await upstream.body?.cancel()
      return unconfirmed()
    }
    const raw = JSON.parse(decodeRequestBody(await readLimitedRequestBody(upstream as unknown as Request, 256_000)))
    const parsed = responseSchema.safeParse(raw)
    if (!parsed.success) return unconfirmed()
    const result = parsed.data
    const channel = result.data?.channel_send
    const status = upstream.ok ? upstream.status : [400, 401, 403, 404, 409, 429, 500, 503].includes(upstream.status) ? upstream.status : 502
    if (newDraft && upstream.ok && result.success && (!channel || channel.method === 'none')) return unconfirmed()
    return Response.json({
      ...result,
      ...(newDraft ? { conversation_id: conversation.id } : {}),
      ...(channel?.success === false ? { data: { ...result.data, channel_send: {
        ...channel,
        error: channel.callId || channel.workflowId || channel.workflow_id || channel.workflowRunId || channel.run_id
          ? 'Delivery started; check the conversation for its latest status.'
          : channel.delivery_status === 'placement_unknown'
          ? 'Call placement is unconfirmed. Check the conversation before retrying.'
          : channel.method === 'voice_agent_call'
            ? 'Voice delivery was not started. Check the lead phone, call opt-out restrictions, and connected Voice sender.'
            : 'Delivery was not started. Check the conversation channel and recipient.',
      } } } : {}),
      ...(!upstream.ok || !result.success ? { error: {
        code: result.error?.code,
        message: status === 401 ? 'Please sign in again to send messages.'
          : status === 403 ? 'You do not have permission to send this intervention.'
            : result.error?.code === 'MESSAGE_SAVE_FAILED' ? 'The intervention message could not be saved.'
              : 'Intervention request failed. Check the conversation before retrying.',
      } } : {}),
    }, { status, headers: { 'Cache-Control': 'no-store, private' } })
  } catch {
    // A timeout does not prove that the API did not save or place the call.
    return unconfirmed()
  }
}