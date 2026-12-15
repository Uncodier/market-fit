import { retryGetResponse } from './retry-get-response'

type ReadOptions = Pick<RequestInit, 'cache' | 'credentials' | 'headers' | 'redirect'> & { method?: 'GET'; signal?: AbortSignal }

/** For interactive GETs with no polling, SWR or other retry owner. Never replay a request body. */
export async function fetchRead(url: string, options: ReadOptions = {}, timeoutMs = 30_000): Promise<Response> {
  // Native composition stays active during body consumption. On older browsers retain the
  // caller's lifecycle signal when present; the retry scheduler still enforces its own budget.
  const parent = options.signal
  const nativeTimeout = typeof AbortSignal.timeout === 'function' && (!parent || typeof AbortSignal.any === 'function')
    ? AbortSignal.timeout(timeoutMs) : undefined
  const controller = parent || nativeTimeout ? undefined : new AbortController()
  const signal = parent && nativeTimeout ? AbortSignal.any([parent, nativeTimeout]) : parent ?? nativeTimeout ?? controller!.signal
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined
  const { cache, credentials, headers, redirect } = options
  try {
    return await retryGetResponse(() => fetch(url, { ...(options.method === 'GET' && { method: 'GET' }), cache, credentials, headers, redirect, signal }), {
      signal, maxRetries: 1, deadline: Date.now() + timeoutMs,
    })
  } finally { clearTimeout(timer) }
}