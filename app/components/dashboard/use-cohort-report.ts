"use client"

import { parseRetryAfter } from '@/lib/http/transient-retry'

import { useState } from "react"
import { useReportResource } from "@/app/hooks/use-report-resource"
import { format, isValid, subDays } from "date-fns"
import { useSite } from "@/app/context/SiteContext"
import { useAuth } from "@/app/hooks/use-auth"
import { CohortReportError, parseCohortReport, type CohortKind } from "./cohort-report-data"
import { isKnownDemoSite } from "@/lib/demo-data"

export type CohortFilters = { segmentId?: string; startDate?: Date; endDate?: Date }

async function fetchCohortReport([url, , kind]: [string, string, CohortKind]) {
  const params = new URL(url, "http://demo.local").searchParams
  if (isKnownDemoSite(params.get("siteId"))) {
    const { loadDemoCohortReport } = await import("@/lib/demo-data/analytics-report")
    return parseCohortReport(await loadDemoCohortReport(kind, params), kind)
  }
  const response = await fetch(url).catch(() => {
    throw new CohortReportError("Unable to connect to the cohort report. Please try again.")
  })
  if (!response.ok) {
    const message = response.status === 401 ? "Sign in to view cohort reports."
      : response.status === 403 ? "You do not have access to this report."
      : response.status === 400 ? "Select valid filters and a shorter date range."
      : response.status === 422 ? "Too many cohort records. Select a shorter date range or a segment."
      : response.status === 429 ? "Too many report requests. Please try again shortly."
      : "Unable to load cohort data. Please try again."
    throw new CohortReportError(message, response.status, parseRetryAfter(response.headers?.get('Retry-After')))
  }
  const body: unknown = await response.json().catch(() => {
    throw new CohortReportError("The cohort report returned an invalid response.")
  })
  return parseCohortReport(body, kind)
}

export function useCohortReport(kind: CohortKind, filters: CohortFilters) {
  const { currentSite, isLoading: siteLoading } = useSite()
  const { user, isLoading: authLoading } = useAuth()
  const [fallback] = useState(() => ({ startDate: subDays(new Date(), 30), endDate: new Date() }))
  const start = filters.startDate ?? fallback.startDate
  const end = filters.endDate ?? fallback.endDate
  const invalidDates = !isValid(start) || !isValid(end) || start > end
  const hasSite = !!currentSite?.id && currentSite.id !== "default"
  const demo = isKnownDemoSite(currentSite?.id)
  const waitingForAuth = authLoading && !demo
  const identity = demo ? currentSite?.id : user?.id
  const params = invalidDates ? null : new URLSearchParams({
    siteId: currentSite?.id ?? "", segmentId: filters.segmentId ?? "all",
    startDate: format(start, "yyyy-MM-dd"), endDate: format(end, "yyyy-MM-dd"),
  })
  const key: [string, string, CohortKind] | null = params && hasSite && identity && !waitingForAuth && !siteLoading
    ? [`/api/${kind === "customers" ? "cohorts" : "leads-cohorts"}?${params}`, identity, kind] : null
  const result = useReportResource(key, fetchCohortReport, Boolean(waitingForAuth || siteLoading))
  // Demo readiness applies only to local fixtures; real-site requests still require a session.
  return { ...result, data: key && !result.error ? result.data : undefined, authLoading: waitingForAuth, signedIn: !!user?.id || demo, hasSite, invalidDates }
}