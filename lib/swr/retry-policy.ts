import { backoffDelay, isTransientHttpStatus } from '@/lib/http/transient-retry'
import { DEFAULT_READ_RETRIES } from '@/lib/http/interactive-read-policy'
import type { Cache, SWRConfiguration } from 'swr'

const ACCESS_ERRORS = new Set(["Forbidden", "Unauthorized", "Not authenticated", "Authentication required"])

export function isTerminalRequestError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const status = Number((error as { status?: unknown }).status)
  if (status >= 400 && status < 500) return status !== 408 && status !== 429
  return ACCESS_ERRORS.has(String((error as { message?: unknown }).message || ""))
}

export function shouldRetryRead(error: unknown): boolean {
  if (isTerminalRequestError(error)) return false
  const details = error as { status?: number; name?: string } | null | undefined
  const status = Number(details?.status)
  return details?.name !== 'AbortError' && (!status || isTransientHttpStatus(status))
}

export const canRetryInForeground = () => typeof document === 'undefined' ||
  (document.visibilityState !== 'hidden' && navigator.onLine)

export const onReadErrorRetry: NonNullable<SWRConfiguration['onErrorRetry']> = (error, key, config, revalidate, options) => {
  if (options.retryCount > (config.errorRetryCount ?? DEFAULT_READ_RETRIES) || !shouldRetryRead(error) || !canRetryInForeground()) return
  setTimeout(() => {
    // Reconnect, focus or manual refresh may already have recovered or replaced this read.
    const cache = (config as { cache?: Cache }).cache
    const current = cache?.get(key)
    if ((!cache || (current && current.error === error && !current.isValidating)) && canRetryInForeground()) revalidate(options)
  }, backoffDelay(options.retryCount - 1, config.errorRetryInterval))
}