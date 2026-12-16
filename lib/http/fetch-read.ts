import { retryGetResponse } from './retry-get-response'
import { DEFAULT_READ_RETRIES, INTERACTIVE_READ_TIMEOUT_MS } from './interactive-read-policy'

type ReadOptions = Pick<RequestInit, 'cache' | 'credentials' | 'headers' | 'redirect'> & { method?: 'GET'; signal?: AbortSignal }

function readSignal(parent: AbortSignal | undefined, timeoutMs: number) {
  if (parent?.aborted) return parent
  if (typeof AbortSignal.timeout === 'function' && (!parent || typeof AbortSignal.any === 'function')) {
    const timeout = AbortSignal.timeout(timeoutMs)
    return parent ? AbortSignal.any([parent, timeout]) : timeout
  }
  // Keep cancellation active through body consumption, not just receipt of headers.
  // Older browsers do not implement AbortSignal.any/timeout; release the listener at expiry.
  const controller = new AbortController()
  const cancel = () => { clearTimeout(timer); controller.abort(parent?.reason) }
  const timer = setTimeout(() => {
    parent?.removeEventListener('abort', cancel)
    controller.abort(new DOMException('Read timed out', 'TimeoutError'))
  }, timeoutMs)
  parent?.addEventListener('abort', cancel, { once: true })
  return controller.signal
}

/** For interactive GETs with no polling, SWR or other retry owner. Never replay a request body. */
export async function fetchRead(url: string, options: ReadOptions = {}, timeoutMs = INTERACTIVE_READ_TIMEOUT_MS): Promise<Response> {
  const signal = readSignal(options.signal, timeoutMs)
  const { cache, credentials, headers, redirect } = options
  return retryGetResponse(() => fetch(url, { ...(options.method === 'GET' && { method: 'GET' }), cache, credentials, headers, redirect, signal }), {
    signal, maxRetries: DEFAULT_READ_RETRIES, deadline: Date.now() + timeoutMs,
  })
}