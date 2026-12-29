/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server"
import { GET as pages } from "@/app/api/traffic/pages/route"
import { GET as referrals } from "@/app/api/traffic/referrals/route"
import { GET as regions } from "@/app/api/traffic/regions/route"
import { GET as devices } from "@/app/api/traffic/devices/route"
import { GET as browsers } from "@/app/api/traffic/browsers/route"
import { createClient, createServiceClient } from "@/lib/supabase/server"
import { requireAnalyticsAccess } from "@/lib/auth/api-analytics-access"
import { readThroughAnalyticsResponseCache } from "@/lib/redis/analytics-response-cache"
import { trafficDatabase, trafficLabels, sessionId, SITE } from "./traffic-database-fixture"
import type { TrafficSession } from "@/lib/traffic/types"

jest.mock("@/lib/supabase/server", () => ({ createServiceClient: jest.fn(), createClient: jest.fn() }))
jest.mock("@/lib/auth/api-analytics-access", () => ({ requireAnalyticsAccess: jest.fn() }))
jest.mock("@/lib/redis/analytics-response-cache", () => ({ readThroughAnalyticsResponseCache: jest.fn(({ load }) => load()) }))

const startDate = new Date("2026-09-01T00:00:00Z")
const endDate = new Date("2026-09-29T23:59:59.999Z")
const access = requireAnalyticsAccess as jest.Mock
const service = createServiceClient as jest.Mock
const userClient = createClient as jest.Mock
const cache = readThroughAnalyticsResponseCache as jest.Mock
const routes = { pages, referrals, regions, devices, browsers }

function request(segmentId = "all") {
  return new NextRequest(`http://localhost/api/traffic/pages?siteId=site-a&segmentId=${segmentId}&startDate=${startDate.toISOString()}&endDate=${endDate.toISOString()}`)
}

function database(data: Partial<TrafficSession>[] = [], error: unknown = null) {
  const db = trafficDatabase(data.map((row, i) => ({ ...row, id: sessionId(i + 1) })), { errorAt: error ? 0 : undefined })
  service.mockResolvedValue(db.client)
  return db
}

beforeEach(() => {
  jest.clearAllMocks()
  access.mockResolvedValue({ siteId: "authorized-site", startDate, endDate, userId: "trusted-user" })
  database()
})

describe.each(Object.entries(routes))("traffic %s report", (name, handler) => {
  it("accepts session auth without userId, uses authorized scope, and versions its cache", async () => {
    const db = database()
    const response = await handler(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: [] })
    expect(db.queries[0].eq).toHaveBeenCalledWith("site_id", "authorized-site")
    expect(db.queries[0].lte).toHaveBeenCalledWith("created_at", endDate.toISOString())
    expect(service).toHaveBeenCalledWith(true)
    const version = name === "pages" || name === "referrals" ? "v4:trusted-user" : "v3"
    expect(cache).toHaveBeenCalledWith(expect.objectContaining({ namespace: `traffic:${name}:${version}`, lockTtlMs: 30_000 }))
    expect(userClient).not.toHaveBeenCalled()
  })

  it.each([400, 401, 403])("stops before cache or elevated queries when access fails (%s)", async status => {
    access.mockResolvedValue({ error: NextResponse.json({ error: "Denied" }, { status }) })
    expect((await handler(request())).status).toBe(status)
    expect(service).not.toHaveBeenCalled()
    expect(cache).not.toHaveBeenCalled()
  })

  it("does not pretend unsupported segment attribution is all-site data", async () => {
    const response = await handler(request("segment-a"))
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ error: expect.stringContaining("Select all segments") })
    expect(service).not.toHaveBeenCalled()
  })

  it("returns a failure rather than a successful empty report on database errors", async () => {
    database([], { message: "private detail" })
    const response = await handler(request())
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: `Unable to load ${name} report` })
  })

  it("counts past 1000 and preserves the complete denominator with a residual bucket", async () => {
    const rows = Array.from({ length: 1234 }, (_, index) => ({
      id: sessionId(index + 1), utm_source: `source-${index % 20}`,
      landing_url: `https://example.test/page-${index % 20}`,
      device: { type: `device-${index % 20}` }, browser: { name: `browser-${index % 20}` },
      location: { country: `country-${index % 20}` },
    }))
    const db = trafficDatabase(rows, { cap: 317 })
    service.mockResolvedValue(db.client)
    const response = await handler(request())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.data.reduce((sum: number, row: { value: number }) => sum + row.value, 0)).toBe(1234)
    expect(body.data).toHaveLength(11)
    expect(body.data[10].name).toBe("Other")
    expect(db.queries).toHaveLength(5)
  })

  it("does not return a partial success when a later page fails", async () => {
    const db = trafficDatabase([{ id: sessionId(1) }, { id: sessionId(2) }], { cap: 1, errorAt: 1 })
    service.mockResolvedValue(db.client)
    const response = await handler(request())
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: `Unable to load ${name} report` })
  })
})

it("keeps unknown and internal cross-navigation in the referral denominator", async () => {
  database([{ referrer: "https://google.com/search" }, { referrer: null }, { referrer: "https://app.makinari.com/dashboard" }])
  const response = await referrals(request())
  const body = await response.json()
  expect(body.data).toEqual([
    { name: "Direct / unknown", value: 1 }, { name: "Google", value: 1 }, { name: "Internal navigation", value: 1 },
  ])
})

it("hydrates only actual campaign tags in referral labels, once per distinct visible ID", async () => {
  const id = "abcdef12-0000-4000-8000-123456789abc"
  const labels = trafficLabels([{ site_id: SITE, id, title: "Winter launch" }])
  userClient.mockResolvedValue(labels)
  database([
    { utm_source: "cold_call", utm_medium: "outbound", utm_campaign: id },
    { utm_source: "cold_call", utm_medium: "outbound", landing_url: `/?utm_campaign=${id}` },
    { landing_url: `/?utm_campaign=${id.toUpperCase()}` },
    { utm_source: `partner - ${id}` },
    { utm_campaign: "plain-text" },
  ])
  const { data } = await (await referrals(request())).json()
  expect(labels.lookup).toHaveBeenCalledTimes(1)
  expect(labels.lookup).toHaveBeenCalledWith("campaigns", "id,site_id,title", "site_id", SITE, "id", [id])
  expect(data).toEqual(expect.arrayContaining([
    { name: "cold_call (outbound) - Winter launch", value: 2 },
    { name: "Campaign UTM - Winter launch", value: 1 },
    { name: `partner - ${id}`, value: 1 }, { name: "Campaign UTM - plain-text", value: 1 },
  ]))
})

it("keeps session counts and source context when campaign titles are inaccessible or blank", async () => {
  const id = "abcdef12-0000-4000-8000-123456789abc"
  userClient.mockResolvedValue(trafficLabels([{ site_id: SITE, id, title: "  " }]))
  database([
    { utm_source: "email", utm_campaign: id },
    { utm_source: "email", utm_campaign: id },
    { utm_source: "partner", utm_campaign: sessionId(1) },
  ])
  const { data } = await (await referrals(request())).json()
  expect(data).toEqual([
    { name: "email - Campaign · abcdef12", value: 2 },
    { name: "partner - Campaign · 00000000", value: 1 },
  ])
})

it("resolves campaign and segment detail pages without leaking query parameters or overriding page titles", async () => {
  const labels = trafficLabels(
    [{ id: sessionId(1), site_id: SITE, title: "Launch" }],
    [{ id: sessionId(2), site_id: SITE, name: "Buyers" }],
  )
  userClient.mockResolvedValue(labels)
  database([
    { landing_url: `/campaigns/${sessionId(1)}?private=1`, current_url: `/segments/${sessionId(2)}/` },
    { landing_url: `/segments/${sessionId(3)}`, custom_data: { page_title: "Custom title" } },
  ])
  const { data } = await (await pages(request())).json()
  expect(data).toEqual([
    { name: "Campaigns > Launch", value: 1 }, { name: "Custom title", value: 1 }, { name: "Segments > Buyers", value: 1 },
  ])
  expect(labels.lookup).toHaveBeenCalledTimes(2)
  expect(labels.lookup).toHaveBeenCalledWith("segments", "id,site_id,name", "site_id", SITE, "id", [sessionId(2)])
})