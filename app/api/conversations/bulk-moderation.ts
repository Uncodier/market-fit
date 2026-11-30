import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { isSameOriginApiRequest } from '@/lib/http/api-proxy-security'
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { acquireOperationLease } from '@/lib/redis/operation-lease'

const inputSchema = z.object({ siteId: z.string().uuid(), selectedConversationId: z.string().uuid().optional() })
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const acceptResult = z.object({ updatedCount: count })
const rejectResult = z.object({ deletedMessages: count, deletedConversations: count, selectedConversationDeleted: z.boolean() })
const headers = { 'Cache-Control': 'private, no-store' }

function failure(error: string, status: number) {
  return Response.json({ success: false, error }, { status, headers: {
    ...headers, ...(status === 409 ? { 'Retry-After': '5' } : {}),
  } })
}

export async function moderatePending(request: Request, action: 'accept' | 'reject') {
  if (!isSameOriginApiRequest(request)) return failure('Origin not allowed', 403)
  try {
    const supabase = await createClient(true)
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return failure('Unauthorized', 401)

    const input = inputSchema.safeParse(JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 8192))))
    if (!input.success) return failure('Invalid request', 400)
    const { siteId, selectedConversationId } = input.data

    const { data: siteAccess, error: siteError } = await supabase.from('sites').select('id').eq('id', siteId).single()
    if (siteError || !siteAccess) return failure('Forbidden', 403)

    // Both actions mutate the same inbox. The lease limits load; the database
    // transaction, not Redis or a list captured by the browser, ensures safety.
    const lease = await acquireOperationLease('moderate-pending-conversations', siteId, 60_000)
    if (!lease) return failure('This operation is already running', 409)
    try {
      const { data, error } = await supabase.rpc('moderate_pending_conversations', {
        p_site_id: siteId,
        p_action: action,
        p_selected_conversation_id: selectedConversationId ?? null,
      })
      if (error) {
        if (error.code === '42501') return failure('Forbidden', 403)
        if (['55P03', '40P01', '40001'].includes(error.code)) return failure('The inbox changed. Please retry.', 409)
        console.error('Bulk moderation failed', { action, code: error.code })
        return failure('Unable to moderate messages', 500)
      }
      const result = (action === 'accept' ? acceptResult : rejectResult).safeParse(data)
      if (!result.success) return failure('Invalid moderation response', 500)
      return Response.json({ success: true, ...result.data }, { headers })
    } finally {
      await lease.release()
    }
  } catch (error) {
    if (error instanceof SyntaxError) return failure('Invalid JSON payload', 400)
    if (error instanceof RequestBodyTooLargeError) return failure(error.message, 413)
    return failure('Internal server error', 500)
  }
}