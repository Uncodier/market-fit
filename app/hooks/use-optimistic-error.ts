import { useState, useEffect, useRef } from "react"
import { DEFAULT_READ_RETRIES } from '@/lib/http/interactive-read-policy'
import { retryTransient } from '@/lib/http/transient-retry'
import { shouldRetryRead } from '@/lib/swr/retry-policy'

export const OPTIMISTIC_ERROR_DELAY_MS = 8000
export const OPTIMISTIC_RETRY_BASE_MS = 1000

export async function retryOnError<T>(
  fn: () => Promise<T>,
  attempts: number = 1 + DEFAULT_READ_RETRIES,
  baseDelayMs: number = OPTIMISTIC_RETRY_BASE_MS
): Promise<T> {
  return retryTransient(fn, { maxRetries: Math.max(0, attempts - 1), baseDelayMs, shouldRetry: shouldRetryRead })
}

/**
 * Delays exposing a load error so brief first-attempt failures do not flash in the UI.
 * The timer starts on the first truthy error and does not reset when the error identity changes.
 */
export function useOptimisticError<T>(
  error: T | null | undefined,
  delay: number = OPTIMISTIC_ERROR_DELAY_MS
): [T | null | undefined, boolean] {
  const failing = Boolean(error)
  const [revealed, setRevealed] = useState(false)
  const startedAtRef = useRef<number | null>(null)
  if (!failing && revealed) setRevealed(false)

  useEffect(() => {
    if (!failing) {
      startedAtRef.current = null
      return
    }
    startedAtRef.current ??= Date.now()
    const remaining = Math.max(delay - (Date.now() - startedAtRef.current), 0)
    const timer = setTimeout(() => setRevealed(true), remaining)
    return () => clearTimeout(timer)
  }, [failing, delay])

  const masking = failing && delay > 0 && !revealed
  return [failing && !masking ? error : undefined, masking]
}

export function useOptimisticLoadState(isLoading: boolean, error: unknown, delay?: number) {
  const [debouncedError, isMaskingError] = useOptimisticError(error, delay)

  return {
    error: debouncedError,
    isLoading: isLoading || isMaskingError,
  }
}
