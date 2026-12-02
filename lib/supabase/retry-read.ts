import { assertRetryActive, isTransientHttpStatus, retryTransient } from '@/lib/http/transient-retry'

const TEMPORARY_CODES = new Set(['PGRST000', 'PGRST001', 'PGRST002', 'PGRST003', '57014', '55P03', '40001', '40P01', '53300'])
const ACCESS_CODES = new Set(['42501', 'PT401', 'PT403', 'PGRST301', 'PGRST302', 'PGRST303'])

export function isTransientPostgrestError(error: unknown, status?: number): boolean {
  if (!error || typeof error !== 'object') return false
  const details = error as { code?: string; message?: string; status?: number; name?: string }
  const http = status ?? details.status ?? 0
  if (http === 401 || http === 403 || ACCESS_CODES.has(details.code ?? '') || details.name === 'AbortError') return false
  return isTransientHttpStatus(http) || TEMPORARY_CODES.has(details.code ?? '') ||
    /^08\d{3}$/.test(details.code ?? '') || (http === 0 &&
      /fetch failed|failed to fetch|networkerror|load failed|econnreset|etimedout|econnrefused/i.test(details.message ?? ''))
}

/** Preserve the last PostgREST result so callers can distinguish denial from outage. */
export async function retryPostgrestRead<T extends { error: unknown; status?: number }>(
  read: () => PromiseLike<T>, signal: AbortSignal,
): Promise<T> {
  let lastResponse: T | undefined
  try {
    return await retryTransient(async () => {
      lastResponse = undefined
      const response = await read()
      assertRetryActive(signal)
      if (response.error && isTransientPostgrestError(response.error, response.status)) {
        lastResponse = response
        throw response.error
      }
      return response
    }, { signal, shouldRetry: error => lastResponse !== undefined || isTransientPostgrestError(error) })
  } catch (error) {
    if (!signal.aborted && lastResponse) return lastResponse
    throw error
  }
}