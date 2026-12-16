import { retryGetResponse } from '@/lib/http/retry-get-response'
import { DEFAULT_READ_RETRIES } from '@/lib/http/interactive-read-policy'

interface FetchWithRetryOptions {
  maxRetries?: number;
  retryDelay?: number;
  initialDelay?: number;
  signal?: AbortSignal;
}

/** Dashboard compatibility adapter: keep null-on-failure without a second retry loop. */
export async function fetchWithRetry(
  fetchFn: (url: string, options?: RequestInit) => Promise<Response | null>,
  url: string,
  options: FetchWithRetryOptions = {},
): Promise<Response | null> {
  try {
    const response = await retryGetResponse(() => fetchFn(url, { signal: options.signal }), {
      signal: options.signal,
      maxRetries: options.maxRetries ?? DEFAULT_READ_RETRIES,
      baseDelayMs: options.retryDelay ?? options.initialDelay ?? 500,
    })
    if (response?.ok) return response
    if (response) {
      void response.body?.cancel().catch(() => {})
      console.error(`[fetchWithRetry] HTTP ${response.status}`)
    }
  } catch (error) {
    if (!options.signal?.aborted && (error as Error | null)?.name !== 'AbortError') {
      console.error('[fetchWithRetry] Read failed')
    }
  }
  return null
}
