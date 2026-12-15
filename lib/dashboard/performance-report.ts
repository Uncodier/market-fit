import 'server-only'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { readThroughAnalyticsResponseCache } from '@/lib/redis/analytics-response-cache'

const SERIES_KEYS = ['leadsCreated', 'conversations', 'engagement', 'tasks', 'meetings', 'sales'] as const
const TOTAL_KEYS = [...SERIES_KEYS, 'contacted'] as const
type Totals = Record<(typeof TOTAL_KEYS)[number], number>
type Day = Record<(typeof SERIES_KEYS)[number], number> & { date: string }
type Report = { current: Totals; previous: Totals; chartData: Day[] }
export type PerformanceMetric = 'leads-contacted' | 'leads-in-conversation' | 'meetings' | 'sales' | 'tasks' | 'metrics-overview'
type Scope = { siteId: string; userId: string; startDate: Date; endDate: Date }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NO_STORE = { 'Cache-Control': 'private, no-store' }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function counts(value: unknown, keys: readonly string[]): boolean {
  return record(value) && keys.every(key => Number.isSafeInteger(value[key]) && Number(value[key]) >= 0)
}

function validReport(value: unknown, scope: Scope): value is Report {
  if (!record(value) || !counts(value.current, TOTAL_KEYS) || !counts(value.previous, TOTAL_KEYS) ||
      !Array.isArray(value.chartData)) return false
  const first = scope.startDate.toISOString().slice(0, 10)
  const last = scope.endDate.toISOString().slice(0, 10)
  const length = (Date.parse(last) - Date.parse(first)) / 86_400_000 + 1
  return value.chartData.length === length && value.chartData.every((day, index) =>
    counts(day, SERIES_KEYS) && day.date === new Date(Date.parse(first) + index * 86_400_000).toISOString().slice(0, 10))
}

function metricValue(actual: number, previous: number) {
  const change = previous > 0 ? ((actual - previous) / previous) * 100 : actual > 0 ? 100 : 0
  return { actual, percentChange: Math.round(change * 10) / 10, periodType: 'monthly' }
}

function project(report: Report, metric: PerformanceMetric) {
  if (metric === 'metrics-overview') {
    const sum = (totals: Totals) => SERIES_KEYS.reduce((total, key) => total + totals[key], 0)
    return {
      ...metricValue(sum(report.current), sum(report.previous)),
      chartData: report.chartData,
      breakdown: Object.fromEntries(SERIES_KEYS.map(key => [key, report.current[key]])),
    }
  }
  const key = metric === 'leads-contacted' ? 'contacted' : metric === 'leads-in-conversation' ? 'engagement' : metric
  return metricValue(report.current[key], report.previous[key])
}

/** Call only after the route's own fresh analytics membership/location authorization. */
export async function performanceMetricResponse(request: Request, scope: Scope, metric: PerformanceMetric): Promise<Response> {
  const params = new URL(request.url).searchParams
  const segment = params.get('segmentId') || 'all'
  // JavaScript dates preserve milliseconds only; reject rather than silently
  // widening/truncating a caller's higher-precision database timestamp.
  const subMillisecondBounds = ['startDate', 'endDate'].some(key =>
    /\.\d{3}\d*[1-9]\d*(?:Z|[+-]\d{2}:?\d{2})?$/i.test(params.get(key) ?? ''))
  if (!UUID.test(scope.siteId) || (segment !== 'all' && !UUID.test(segment)) ||
      subMillisecondBounds ||
      !Number.isFinite(scope.startDate.getTime()) || !Number.isFinite(scope.endDate.getTime()) ||
      scope.endDate < scope.startDate || scope.endDate.getTime() - scope.startDate.getTime() > 3660 * 86_400_000 ||
      ['siteId', 'startDate', 'endDate', 'segmentId'].some(key => params.getAll(key).length > 1)) {
    return NextResponse.json({ error: 'Invalid report filters' }, { status: 400, headers: NO_STORE })
  }

  // Route/group/client userId are deliberately excluded: all authorized consumers
  // share one aggregate, partitioned by trusted actor, environment and exact scope.
  const cacheUrl = new URL('https://report.internal/performance')
  cacheUrl.search = new URLSearchParams({
    siteId: scope.siteId, segmentId: segment,
    startDate: scope.startDate.toISOString(), endDate: scope.endDate.toISOString(),
    environment: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  }).toString()
  try {
    const response = await readThroughAnalyticsResponseCache({
      request: new Request(cacheUrl),
      namespace: `performance:aggregate:v1:${scope.userId}`,
      siteId: scope.siteId,
      lockTtlMs: 30_000,
      load: async () => {
        const client = await createServiceClient(true)
        const { data, error } = await client.rpc('read_performance_report', {
          p_site_id: scope.siteId,
          p_start: scope.startDate.toISOString(), p_end: scope.endDate.toISOString(),
          p_segment_id: segment === 'all' ? null : segment,
        }).abortSignal(AbortSignal.timeout(10_000))
        if (error || !validReport(data, scope)) {
          // Missing migration, timeout and malformed results must never become zero metrics.
          return NextResponse.json({ error: 'Performance report unavailable' }, {
            status: error?.code === 'PGRST202' ? 503 : 500, headers: NO_STORE,
          })
        }
        return NextResponse.json(data, { headers: NO_STORE })
      },
    })
    if (!response.ok) {
      const headers = new Headers(response.headers)
      headers.set('Cache-Control', NO_STORE['Cache-Control'])
      return new Response(response.body, { status: response.status, headers })
    }
    const report: unknown = await response.json()
    if (!validReport(report, scope)) throw new Error('Invalid cached report')
    return NextResponse.json(project(report, metric), {
      headers: { ...NO_STORE, 'X-Cache': response.headers.get('X-Cache') ?? 'COMPUTED' },
    })
  } catch {
    return NextResponse.json({ error: 'Performance report unavailable' }, { status: 500, headers: NO_STORE })
  }
}