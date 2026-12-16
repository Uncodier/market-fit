"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import useSWR, { unstable_serialize, useSWRConfig, type BareFetcher } from "swr"
import { useReportExportResource } from "@/app/dashboard/export/ReportExportScope"
import { DEFAULT_READ_RETRIES } from '@/lib/http/interactive-read-policy'
import { retryTransient } from '@/lib/http/transient-retry'
import { canRetryInForeground, shouldRetryRead } from '@/lib/swr/retry-policy'

// Report resources do not present a cached error as the new attempt's result.
export function useReportResource<Data, RequestError = Error>(
  key: string | readonly unknown[] | null,
  fetcher: BareFetcher<Data>,
  waitingForReadiness = false,
) {
  const serializedKey = unstable_serialize(key)
  const { cache } = useSWRConfig()
  const visit = useMemo(() => ({ serializedKey }), [serializedKey])
  const activeVisit = useRef<typeof visit | null>(null)
  useLayoutEffect(() => {
    activeVisit.current = visit
    return () => { activeVisit.current = null }
  }, [visit])
  const [mountedKey, setMountedKey] = useState("")
  const initialError = useMemo(() => cache.get(serializedKey)?.error, [cache, serializedKey])
  const result = useSWR<Data, RequestError>(key, (...args: Parameters<BareFetcher<Data>>) => {
    let previousFailure: { error: unknown } | undefined
    const canRetry = () => activeVisit.current === visit && canRetryInForeground()
    return retryTransient(async () => {
      // A retired account, filter or unmounted report must not start another request.
      if (previousFailure && !canRetry()) throw previousFailure.error
      return fetcher(...args)
    }, {
      maxRetries: DEFAULT_READ_RETRIES,
      maxRetryAfterMs: 10_000,
      shouldRetry: error => {
        previousFailure = { error }
        return shouldRetryRead(error) && canRetry()
      },
      retryAfter: error => {
        const retryAfter = (error as { retryAfter?: unknown } | null)?.retryAfter
        return typeof retryAfter === 'number' && Number.isFinite(retryAfter) ? retryAfter : 0
      },
    })
  }, {
    keepPreviousData: false,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
    dedupingInterval: 30_000,
    // Avoid SWR's deferred mount refresh when both data and an error are cached.
    revalidateIfStale: !initialError,
  })

  const { mutate } = result
  useEffect(() => {
    if (serializedKey) {
      const cached = cache.get(serializedKey)
      // SWR may have started an error-only retry already. Reuse that request;
      // otherwise explicitly retry, including when another subscriber exists.
      if (initialError && cached && cached.error === initialError && !cached.isValidating) void mutate()
    }
    // Keep the cached failure hidden until the effect can start revalidation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMountedKey(serializedKey)
  }, [serializedKey, cache, initialError, mutate])

  const isLoading = waitingForReadiness || Boolean(serializedKey && (
    mountedKey !== serializedKey || result.isLoading || result.isValidating ||
    (result.data === undefined && !result.error)
  ))
  useReportExportResource(key, result.data, Boolean(serializedKey && !isLoading && !result.error && result.data !== undefined))
  return {
    ...result,
    isLoading,
    error: serializedKey && !isLoading ? result.error : undefined,
    data: serializedKey && !isLoading && !result.error ? result.data : undefined,
  }
}