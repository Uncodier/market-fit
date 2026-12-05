import { createClient } from '@/lib/supabase/client'
import { parseRetryAfter, retryTransient } from '@/lib/http/transient-retry'
import { withTimeout } from './request-timeout'

/** Only the same-origin proxy can attest that a POST never reached the executor. */
export async function sendAssistantRequest(send: () => Promise<Response>, options: {
  actor: string | null; requestId?: unknown; headers: Record<string, string>; signal: AbortSignal
  canSend?: (actor: string | null) => boolean
}) {
  const { actor, requestId, headers, signal, canSend } = options
  let refused: Response | undefined
  try {
    return await retryTransient(async () => {
      if (refused) {
        if (canSend?.(actor) === false) return refused
        const auth = createClient().auth
        // Do not rotate a token for a different account or reuse stale authorization.
        const session = await withTimeout((async () => {
          const current = await auth.getSession()
          if (current.error || current.data.session?.user?.id !== actor) return null
          if (refused!.status !== 401) return current.data.session
          const refreshed = await auth.refreshSession()
          return refreshed.error ? null : refreshed.data.session
        })(), 10_000, 'Session recovery timed out.').catch(() => null)
        if (!session?.access_token || session.user?.id !== actor || signal.aborted || canSend?.(actor) === false) return refused
        headers.Authorization = `Bearer ${session.access_token}`
        void refused.body?.cancel().catch(() => {})
      }
      const response = await send()
      if (!refused && actor && typeof requestId === 'string' && requestId.trim() &&
        (response.status === 401 || response.status === 503) && response.headers.get('x-assistant-not-started') === '1') {
        refused = response
        throw response
      }
      return response
    }, { signal, maxRetries: 1, shouldRetry: error => !!refused && error === refused,
      retryAfter: () => parseRetryAfter(refused?.headers.get('retry-after')) })
  } catch (error) {
    if (refused && error === refused) return refused
    throw error
  }
}