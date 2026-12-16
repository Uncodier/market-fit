import { assertRetryActive } from '@/lib/http/transient-retry'
import { SITE_READ_ATTEMPT_MS } from './selector-deadlines'

class SiteReadTimeout extends Error {
  readonly status = 408
  constructor() { super('Site loading timed out. Please try again.') }
}

/** One directory/settings attempt, including body consumption. Only its own
 * timeout is recoverable; cancellation of the owning generation is terminal. */
export async function siteReadAttempt<T>(parent: AbortSignal | undefined, read: (signal: AbortSignal) => PromiseLike<T>) {
  assertRetryActive(parent)
  const controller = new AbortController()
  const cancel = () => controller.abort(parent?.reason)
  parent?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(() => controller.abort(), SITE_READ_ATTEMPT_MS)
  const { signal } = controller
  try {
    // Don't release the retry slot at timeout: an abort-ignoring transport may
    // still be running. The generation deadline bounds UI wait independently.
    return await read(signal)
  } catch (error) {
    assertRetryActive(parent)
    throw signal.aborted ? new SiteReadTimeout() : error
  } finally {
    clearTimeout(timer)
    parent?.removeEventListener('abort', cancel)
  }
}