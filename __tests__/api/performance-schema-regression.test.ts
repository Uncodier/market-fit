/** @jest-environment node */

import { NextRequest } from "next/server"
import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { GET as performance } from "@/app/api/dashboard/performance/route"
import { createClient, createServiceClient } from "@/lib/supabase/server"
import { readThroughJsonCache } from "@/lib/redis/json-cache"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn(), createServiceClient: jest.fn() }))
jest.mock("@/lib/redis/control-plane", () => ({
  checkRateLimit: jest.fn(async () => ({ allowed: true })),
  hashRedisKeyPart: jest.fn(async (value: string) => value),
}))
jest.mock("@/lib/redis/json-cache", () => ({
  normalizedRequestCacheKey: jest.fn(async () => "test-cache"),
  readThroughJsonCache: jest.fn(),
}))

const siteId = "00000000-0000-4000-8000-000000000001"
const segmentId = "00000000-0000-4000-8000-000000000002"
const startDate = "2026-08-29T00:00:00.000Z"
const endDate = "2026-09-29T23:59:59.999Z"
const zeroSeries = { leadsCreated: 0, conversations: 0, engagement: 0, tasks: 0, meetings: 0, sales: 0 }
const currentSeries = { leadsCreated: 2, conversations: 1, engagement: 3, tasks: 4, meetings: 5, sales: 6 }
const metrics = [
  ["leads-contacted", 7, 250], ["leads-in-conversation", 3, 200],
  ["meetings", 5, 400], ["sales", 6, 100], ["tasks", 4, 100], ["metrics-overview", 21, 110],
] as const
const requests: Array<{ url: URL; init?: RequestInit }> = []
const cacheable = jest.fn()
const authRpc = jest.fn()
let role: string | null
let locationRestricted: boolean
let rpcError: { code: string; message: string } | undefined
let payload: unknown

// This is the RPC wire contract, not an emulation of its SQL. Database semantics
// (including lead-linked segments) are covered by disposable PostgreSQL tests.
function report(empty = false) {
  return {
    current: { ...(empty ? zeroSeries : currentSeries), contacted: empty ? 0 : 7 },
    previous: empty ? { ...zeroSeries, contacted: 0 } : {
      leadsCreated: 1, conversations: 2, engagement: 1, tasks: 2, meetings: 1, sales: 3, contacted: 2,
    },
    chartData: Array.from({ length: 32 }, (_, index) => {
      const date = new Date(Date.parse(startDate) + index * 86_400_000).toISOString().slice(0, 10)
      return { date, ...(!empty && date === "2026-09-10" ? currentSeries : zeroSeries) }
    }),
  }
}

const restFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input))
  requests.push({ url, init })
  // Fail any fallback to sites.timezone or row-level metric queries.
  if (url.pathname !== "/rest/v1/rpc/read_performance_report") {
    return Response.json({ code: "42703", message: "Unexpected row query" }, { status: 400 })
  }
  return rpcError
    ? Response.json(rpcError, { status: rpcError.code === "PGRST202" ? 404 : 500 })
    : Response.json(payload)
})

function request(metric = "dashboard", filters: Record<string, string> = {}) {
  const path = metric === "dashboard" ? "dashboard/performance" : `performance/${metric}`
  return new NextRequest(`https://example.test/api/${path}?${new URLSearchParams({
    siteId, segmentId: "all", startDate, endDate, group: "outcomes", ...filters,
  })}`, { headers: { cookie: "session=test" } })
}

function get(metric: string): (req: NextRequest) => Promise<Response> {
  return jest.requireActual(`@/app/api/performance/${metric}/route`).GET
}

function expectRpcArgs(segment: string | null = null) {
  expect(requests).toHaveLength(1)
  const { url, init } = requests[0]
  expect(url.href).toBe("https://database.example.test/rest/v1/rpc/read_performance_report")
  expect(init?.method).toBe("POST")
  expect(JSON.parse(String(init?.body))).toEqual({
    p_site_id: siteId, p_start: startDate, p_end: endDate, p_segment_id: segment,
  })
  expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-service-key")
  expect(new Headers(init?.headers).get("apikey")).toBe("test-service-key")
  expect(init?.signal).toBeDefined()
  expect(createServiceClient).toHaveBeenCalledWith(true)
  expect(authRpc).toHaveBeenCalledWith("current_user_site_role", { p_site_id: siteId })
  expect(authRpc).toHaveBeenCalledWith("current_user_has_site_location_restrictions", { p_site_id: siteId })
}

beforeEach(() => {
  jest.clearAllMocks()
  requests.length = 0
  role = "owner"
  locationRestricted = false
  rpcError = undefined
  payload = report()
  jest.spyOn(console, "error").mockImplementation(() => {})
  authRpc.mockImplementation(async (name: string) => ({
    data: name === "current_user_site_role" ? role : locationRestricted, error: null,
  }))
  ;(createClient as jest.Mock).mockResolvedValue({
    auth: { getUser: jest.fn(async () => ({ data: { user: { id: "member" } }, error: null })) },
    rpc: authRpc,
  })
  ;(readThroughJsonCache as jest.Mock).mockImplementation(async ({ compute }) => {
    const value = await compute()
    cacheable(value)
    return { status: "computed", value }
  })
  // Exercise the real SDK's URL, body, headers and error decoding, and real
  // route authorization/helper/cache adapter; only external I/O is substituted.
  ;(createServiceClient as jest.Mock).mockResolvedValue(createSupabaseClient(
    "https://database.example.test", "test-service-key", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: restFetch },
    }
  ))
})

afterEach(() => { jest.restoreAllMocks() })

it("loads nonzero dashboard outcomes without sites.timezone or row queries", async () => {
  const response = await performance(request())
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    "leads-contacted": { actual: 7, percentChange: 250 },
    "leads-in-conversation": { actual: 3, percentChange: 200 },
    meetings: { actual: 5, percentChange: 400 },
    sales: { actual: 6, percentChange: 100 },
    "metrics-overview": { actual: 21, percentChange: 110, chartData: report().chartData },
  })
  expect(requests.length).toBeGreaterThan(0)
  for (const { url, init } of requests) {
    expect(url.pathname).toBe("/rest/v1/rpc/read_performance_report")
    expect(JSON.parse(String(init?.body))).toEqual({
      p_site_id: siteId, p_start: startDate, p_end: endDate, p_segment_id: null,
    })
  }
})

it.each(metrics)("%s projects current/previous totals from one RPC without a client userId", async (metric, actual, percentChange) => {
  const response = await get(metric)(request(metric))
  expect(response.status).toBe(200)
  expect(response.headers.get("Cache-Control")).toBe("private, no-store")
  const body = await response.json()
  expect(body).toMatchObject({ actual, percentChange, periodType: "monthly" })
  if (metric === "metrics-overview") {
    expect(body.breakdown).toEqual(currentSeries)
    expect(body.chartData).toEqual(report().chartData)
    expect(body.chartData[0]).toEqual({ date: "2026-08-29", ...zeroSeries })
    expect(body.chartData.at(-1)).toEqual({ date: "2026-09-29", ...zeroSeries })
  }
  expectRpcArgs()
  expect(cacheable).toHaveBeenCalledTimes(1)
})

it.each(metrics)("%s sends one site/segment/date scope for both periods", async metric => {
  const response = await get(metric)(request(metric, { segmentId, userId: "untrusted-user" }))
  expect(response.status).toBe(200)
  expectRpcArgs(segmentId)
})

it.each(metrics)("%s succeeds for a complete zero-filled empty report", async metric => {
  payload = report(true)
  const response = await get(metric)(request(metric))
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ actual: 0, percentChange: 0 })
  expectRpcArgs()
  expect(cacheable).toHaveBeenCalledTimes(1)
})

describe.each(metrics)("%s aggregate failures", metric => {
  it.each([["PGRST202", 503], ["57014", 500]] as const)("%s is not a cacheable zero/partial KPI", async (code, status) => {
    rpcError = { code, message: "private database details" }
    const response = await get(metric)(request(metric))
    expect(response.status).toBe(status)
    expect(response.headers.get("Cache-Control")).toBe("private, no-store")
    expect(await response.json()).toEqual({ error: "Performance report unavailable" })
    expectRpcArgs()
    expect(cacheable).not.toHaveBeenCalled()
  })

  it.each(["current", "previous", "chartData"] as const)("incomplete %s never becomes partial success", async field => {
    payload = { ...report(), [field]: field === "chartData" ? [] : {} }
    const response = await get(metric)(request(metric))
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: "Performance report unavailable" })
    expect(cacheable).not.toHaveBeenCalled()
  })

  it("does not cache an unexpected client failure", async () => {
    ;(createServiceClient as jest.Mock).mockRejectedValue(new Error("private details"))
    const response = await get(metric)(request(metric))
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: "Performance report unavailable" })
    expect(cacheable).not.toHaveBeenCalled()
  })
})

it.each([["PGRST202", 503], ["57014", 502]] as const)("dashboard %s cannot publish partial outcomes", async (code, status) => {
  rpcError = { code, message: "private database details" }
  const response = await performance(request())
  expect(response.status).toBe(status)
  expect(await response.json()).toEqual({ error: "Failed to load performance metrics" })
  expect(cacheable).not.toHaveBeenCalled()
})

describe.each(metrics)("%s authorization and validation", metric => {
  it.each(["anonymous", "nonmember", "location-restricted"])("denies %s before cache/service access", async denial => {
    const req = request(metric)
    if (denial === "anonymous") req.headers.delete("cookie")
    if (denial === "nonmember") role = null
    if (denial === "location-restricted") locationRestricted = true
    const response = await get(metric)(req)
    expect(response.status).toBe(denial === "anonymous" ? 401 : 403)
    expect(readThroughJsonCache).not.toHaveBeenCalled()
    expect(createServiceClient).not.toHaveBeenCalled()
    expect(restFetch).not.toHaveBeenCalled()
  })

  it.each<Record<string, string>>([
    { siteId: "not-a-uuid" }, { segmentId: "not-a-uuid" },
    { startDate: "invalid" }, { startDate: endDate, endDate: startDate },
  ])("rejects invalid filters %j before cache/service access", async filters => {
    const response = await get(metric)(request(metric, filters))
    expect(response.status).toBe(400)
    expect(readThroughJsonCache).not.toHaveBeenCalled()
    expect(createServiceClient).not.toHaveBeenCalled()
    expect(restFetch).not.toHaveBeenCalled()
  })
})