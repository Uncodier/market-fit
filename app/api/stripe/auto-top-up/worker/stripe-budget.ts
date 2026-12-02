import 'server-only'
import Stripe from 'stripe'
import { isTransientHttpStatus, parseRetryAfter, retryTransient } from '@/lib/http/transient-retry'

const ATTEMPT_TIMEOUT_MS = 10_000

export function createWorkerStripe(key: string, deadline: number, fetchImpl = fetch) {
  return new Stripe(key, {
    apiVersion: '2025-05-28.basil', timeout: ATTEMPT_TIMEOUT_MS, maxNetworkRetries: 0,
    httpClient: Stripe.createFetchHttpClient(async (url: string, init?: RequestInit) => {
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error('Top-up Stripe deadline expired')
      const timeout = AbortSignal.timeout(Math.min(ATTEMPT_TIMEOUT_MS, remaining))
      try {
        const response = await fetchImpl(url, { ...init, cache: 'no-store', redirect: 'error',
          signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout })
        // Keep body transport errors in the fetch phase, where Stripe reports
        // them as connection failures rather than invalid JSON.
        const body = await response.text()
        return new Response(body || null, { status: response.status, headers: response.headers })
      } catch (cause) {
        // Stripe retries some top-level socket codes even with zero retries.
        // Keep those codes in the cause so only our read policy can replay.
        throw new Error('Top-up Stripe transport unavailable', { cause })
      }
    }),
  })
}

type StripeReadError = { type?: string; statusCode?: number; headers?: Record<string, string> }

export function retryWorkerStripeRead<T>(read: () => Promise<T>, deadline: number): Promise<T> {
  return retryTransient(read, {
    deadline,
    maxRetryAfterMs: 10_000,
    shouldRetry: error => {
      const details = error as StripeReadError | null | undefined
      if (details?.headers?.['stripe-should-retry'] === 'false') return false
      return details?.type === 'StripeConnectionError' || isTransientHttpStatus(details?.statusCode ?? 0)
    },
    retryAfter: error => parseRetryAfter((error as StripeReadError | null)?.headers?.['retry-after']),
  })
}