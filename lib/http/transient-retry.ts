const MAX_RETRIES = 3
const MAX_DELAY_MS = 5_000

export function isTransientHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599 && status !== 501 && status !== 505)
}

export function backoffDelay(retryIndex: number, baseDelayMs = 250): number {
  return Math.min(MAX_DELAY_MS, Math.round(baseDelayMs * 2 ** retryIndex * (0.75 + Math.random() * 0.5)))
}

export function parseRetryAfter(value?: string | null): number {
  if (!value?.trim()) return 0
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000)
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0
}

export function assertRetryActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Request aborted', 'AbortError')
}

function wait(delay: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    assertRetryActive(signal)
    const cancel = () => { clearTimeout(timer); reject(signal?.reason ?? new DOMException('Request aborted', 'AbortError')) }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    }, delay)
    signal?.addEventListener('abort', cancel, { once: true })
  })
}

/** One retry owner per replay-safe operation. Callers retain their overall deadline. */
export async function retryTransient<T>(operation: () => PromiseLike<T>, options: {
  shouldRetry: (error: unknown) => boolean
  signal?: AbortSignal
  retryAfter?: (error: unknown) => number
  maxRetryAfterMs?: number
  maxRetries?: number
  baseDelayMs?: number
  deadline?: number
}): Promise<T> {
  const retryLimit = Math.min(MAX_RETRIES, Math.floor(options.maxRetries ?? MAX_RETRIES)) || 0
  for (let retry = 0; ; retry += 1) {
    assertRetryActive(options.signal)
    if (options.deadline !== undefined && Date.now() >= options.deadline) throw new Error('Retry deadline expired')
    try {
      return await operation()
    } catch (error) {
      if (options.signal?.aborted || retry >= retryLimit || !options.shouldRetry(error)) throw error
      const requested = options.retryAfter?.(error) ?? 0
      // Don't retry earlier than the provider requested or stall past the interactive budget.
      if (requested > (options.maxRetryAfterMs ?? MAX_DELAY_MS)) throw error
      const delay = Math.max(requested, backoffDelay(retry, options.baseDelayMs))
      if (options.deadline !== undefined && Date.now() + delay >= options.deadline) throw error
      await wait(delay, options.signal)
    }
  }
}