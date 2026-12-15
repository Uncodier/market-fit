import { isTransientHttpStatus, parseRetryAfter, retryTransient } from './transient-retry'

/** For replay-safe GETs only. Preserve the final HTTP response for the normal error handler. */
export async function retryGetResponse<T extends Response | null>(read: () => Promise<T>, options: {
  signal?: AbortSignal; maxRetries?: number; baseDelayMs?: number; deadline?: number
  /** Opt in only for a known session-cookie propagation race; uses the same retry budget. */
  maxUnauthorizedRetries?: number
} = {}): Promise<T> {
  class TemporaryResponse { constructor(readonly response: T) {} }
  let previous: Response | null = null
  let remainingUnauthorizedRetries = options.maxUnauthorizedRetries ?? 0
  try {
    return await retryTransient(async () => {
      if (previous) { void previous.body?.cancel().catch(() => {}); previous = null }
      const response = await read()
      const cookieRace = response?.status === 401 && remainingUnauthorizedRetries > 0
      if (cookieRace) remainingUnauthorizedRetries -= 1
      if (response && (isTransientHttpStatus(response.status) || cookieRace)) {
        previous = response
        throw new TemporaryResponse(response)
      }
      return response
    }, {
      ...options,
      shouldRetry: error => {
        if (error instanceof TemporaryResponse) return true
        const details = error as { status?: number; response?: { status?: number }; name?: string } | null
        const status = details?.status ?? details?.response?.status
        return details?.name !== 'AbortError' && (status ? isTransientHttpStatus(status) : error instanceof TypeError)
      },
      retryAfter: error => error instanceof TemporaryResponse
        ? parseRetryAfter(error.response?.headers?.get('retry-after')) : 0,
    })
  } catch (error) {
    if (error instanceof TemporaryResponse && !options.signal?.aborted) return error.response
    throw error
  }
}