"use client"

import { useReportResource } from "@/app/hooks/use-report-resource"
import { format } from "date-fns"
import { useAuth } from "@/app/hooks/use-auth"
import { useSite } from "@/app/context/SiteContext"
import { useWidgetContext } from "@/app/context/WidgetContext"
import { useReportDataContext } from "@/app/dashboard/ReportDataContext"
import { isReportBatch, reportCurrencyOptions, reportMetricKeys, type ReportBatch, type ReportBatchKind } from "@/lib/dashboard/report-groups"
import { isKnownDemoSite } from "@/lib/demo-data"
import { parseRetryAfter } from '@/lib/http/transient-retry'

export class DashboardBatchError extends Error {
  constructor(message: string, readonly status?: number, readonly availableCurrencies?: string[], readonly retryAfter?: number) {
    super(message)
    this.name = "DashboardBatchError"
  }
}

function useDashboardBatch(kind: ReportBatchKind, startDate: Date, endDate: Date, segmentId = "all") {
  const { currentSite, isLoading: siteLoading } = useSite()
  const { user, isLoading: authLoading } = useAuth()
  const widgetContext = useWidgetContext()
  const { performanceGroup, overviewGroup, currency } = useReportDataContext()
  const group = kind === "performance" ? performanceGroup : overviewGroup
  const enabled = !(kind === "overview" && group === "activity")
  const localDemo = isKnownDemoSite(currentSite?.id)
  const widgetsReady = widgetContext?.shouldExecuteWidgets !== false
  const params = new URLSearchParams({
    siteId: currentSite?.id ?? "",
    segmentId,
    startDate: format(startDate, "yyyy-MM-dd"),
    endDate: format(endDate, "yyyy-MM-dd"),
  })
  if (group) params.set("group", group)
  if (kind === "overview" && currency) params.set("currency", currency)
  const url = `/api/dashboard/${kind}?${params}`
  const hasSite = Boolean(currentSite?.id && currentSite.id !== "default")
  // Identity isolates browser caches across sessions; never send it as authority.
  const identity = localDemo ? currentSite?.id : user?.id
  const key = enabled && widgetsReady && hasSite && !siteLoading && (localDemo || !authLoading) && identity
    ? [url, identity] : null

  const batch = useReportResource<ReportBatch, DashboardBatchError>(
    key,
    async ([requestUrl]: [string, string | undefined]) => {
      if (localDemo) {
        const { loadDemoDashboardBatch } = await import("@/lib/demo-data/overview-report")
        const data = await loadDemoDashboardBatch(kind, new URL(requestUrl, "http://demo.local").searchParams)
        const keys = reportMetricKeys(kind, group)
        if (!keys || !isReportBatch(data, keys)) throw new DashboardBatchError(`Invalid ${kind} demo metrics`)
        return data
      }
      const response = await fetch(requestUrl)
      if (!response.ok) {
        if (response.status === 422) {
          const body = await response.json().catch(() => null)
          const currencies = reportCurrencyOptions(body?.availableCurrencies)
          if (currencies) throw new DashboardBatchError("Select a currency to view revenue metrics", 422, currencies)
        }
        throw new DashboardBatchError(`Failed to load ${kind} metrics`, response.status, undefined,
          parseRetryAfter(response.headers?.get('Retry-After')))
      }
      const data: unknown = await response.json()
      const keys = reportMetricKeys(kind, group)
      if (!keys || !isReportBatch(data, keys)) throw new DashboardBatchError(`Invalid ${kind} metrics response`)
      return data
    }
  )

  const status = !enabled ? "disabled"
    : (!localDemo && authLoading) || siteLoading ? "loading"
    : !identity ? "unauthenticated"
    : !hasSite ? "no-site"
    : !widgetsReady || batch.isLoading || batch.isValidating || (!batch.data && !batch.error) ? "loading"
    : batch.error ? "error" : "ready"
  const isLoading = status === "loading"
  return {
    ...batch,
    status,
    isLoading,
    // Neither a prior error nor stale figures represent the active attempt.
    error: status === "error" ? batch.error : undefined,
    data: status === "ready" ? batch.data : undefined,
  }
}

export function useDashboardPerformance(startDate: Date, endDate: Date, segmentId = "all") {
  return useDashboardBatch("performance", startDate, endDate, segmentId)
}

export function useDashboardOverview(startDate: Date, endDate: Date, segmentId = "all") {
  return useDashboardBatch("overview", startDate, endDate, segmentId)
}

export function usePerformanceSlice<T>(
  key: string,
  startDate: Date,
  endDate: Date,
  segmentId = "all"
) {
  const { data, isLoading, error, mutate } = useDashboardPerformance(startDate, endDate, segmentId)
  return { data: error ? null : (data?.[key] as T) ?? null, isLoading, error, mutate }
}

export function useOverviewSlice<T>(
  key: string,
  startDate: Date,
  endDate: Date,
  segmentId = "all"
) {
  const { data, isLoading, error, mutate } = useDashboardOverview(startDate, endDate, segmentId)
  return { data: error ? null : (data?.[key] as T) ?? null, isLoading, error, mutate }
}
