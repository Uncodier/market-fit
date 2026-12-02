import { backoffDelay, isTransientHttpStatus } from '@/lib/http/transient-retry'
import type { SWRConfiguration } from 'swr'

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

export const onReadErrorRetry: NonNullable<SWRConfiguration['onErrorRetry']> = (error, _key, config, revalidate, options) => {
  if (options.retryCount > (config.errorRetryCount ?? 3) || !shouldRetryRead(error) || !canRetryInForeground()) return
  setTimeout(() => {
    if (canRetryInForeground()) revalidate(options)
  }, backoffDelay(options.retryCount - 1, config.errorRetryInterval))
}