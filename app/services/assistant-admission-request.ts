import { createClient } from '@/lib/supabase/client'
import { parseRetryAfter, retryTransient } from '@/lib/http/transient-retry'
import { withTimeout } from './request-timeout'

// The locked auth SDK can schedule refresh retries within a 30s window.
export const ASSISTANT_SESSION_WAIT_MS = 30_000
const HEADER_WAIT_MS = 75_000 // The ordinary proxy waits up to 60s for upstream headers.

async function waitForHeaders(send: (signal: AbortSignal) => Promise<Response>, signal?: AbortSignal) {
  if (signal) return send(signal) // An explicit caller timeout spans attempts and the response.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), HEADER_WAIT_MS)
  try {
    return await send(controller.signal)
  } finally {
    clearTimeout(timer) // The stream has separate idle and total deadlines.
  }
}

/** Only the same-origin proxy can attest that a POST never reached the executor. */
export async function sendAssistantRequest(send: (signal: AbortSignal) => Promise<Response>, options: {
  actor: string | null; requestId?: unknown; headers: Record<string, string>; signal?: AbortSignal
  canSend?: (actor: string | null) => boolean
}) {
  const { actor, requestId, headers, signal, canSend } = options
  let refused: Response | undefined
  let resubmitted = false
  try {
    return await retryTransient(async () => {
      if (refused) {
        const deadline = Date.now() + ASSISTANT_SESSION_WAIT_MS
        const currentTurn = () => Date.now() < deadline && !signal?.aborted && canSend?.(actor) !== false
        if (!currentTurn()) return refused
        const auth = createClient().auth
        // Do not rotate a token for a different account or reuse stale authorization.
        const session = await withTimeout((async () => {
          const current = await auth.getSession()
          if (current.error || current.data.session?.user?.id !== actor || !currentTurn()) return null
          if (refused!.status !== 401) return current.data.session
          const refreshed = await auth.refreshSession()
          return refreshed.error ? null : refreshed.data.session
        })(), ASSISTANT_SESSION_WAIT_MS, 'Session recovery timed out.').catch(() => null)
        if (!session?.access_token || session.user?.id !== actor || !currentTurn()) return refused
        headers.Authorization = `Bearer ${session.access_token}`
        void refused.body?.cancel().catch(() => {})
        resubmitted = true
      }
      const response = await waitForHeaders(send, signal)
      if (!refused && actor && typeof requestId === 'string' && requestId.trim() &&
        (response.status === 401 || response.status === 503) && response.headers.get('x-assistant-not-started') === '1') {
        refused = response
        throw response
      }
      return response
    }, { signal, maxRetries: 1, shouldRetry: error => !!refused && error === refused,
      retryAfter: () => parseRetryAfter(refused?.headers.get('retry-after')) })
  } catch (error) {
    if (refused && !resubmitted) return refused
    throw error
  }
}