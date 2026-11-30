/** @jest-environment node */

import { readFileSync } from "node:fs"
import { join } from "node:path"

const routes = {
  performance: [
    "approved-contents",
    "completed-requirements",
    "contents-approved",
    "conversations",
    "images-generated",
    "leads-contacted",
    "leads-in-conversation",
    "meetings",
    "metrics-overview",
    "requirements-completed",
    "sales",
    "tasks",
    "tokens",
    "video-minutes",
  ],
  traffic: [
    "attribution",
    "browsers",
    "client-conversion",
    "devices",
    "lead-conversion",
    "pages",
    "referrals",
    "regions",
    "session-events",
    "session-events-combined",
    "session-events-referrers",
    "session-time",
    "visits",
  ],
} as const

const aggregateMetrics = new Set([
  "leads-contacted", "leads-in-conversation", "meetings", "metrics-overview", "sales", "tasks",
])
const aggregateSource = readFileSync(
  join(process.cwd(), "lib", "dashboard", "performance-report.ts"), "utf8"
)

describe("direct analytics cache boundaries", () => {
  it.each(
    Object.entries(routes).flatMap(([group, names]) =>
      names.map((name) => [group, name])
    )
  )("%s/%s authorizes before reading the cache", (group, name) => {
    const source = readFileSync(
      join(process.cwd(), "app", "api", group, name, "route.ts"),
      "utf8"
    )
    const handler = source.slice(source.indexOf("export async function GET"))
    const accessIndex = handler.indexOf("requireAnalyticsAccess(request")
    const delegated = group === "performance" && aggregateMetrics.has(name)
    const cacheIndex = handler.indexOf(delegated
      ? "performanceMetricResponse(request, access,"
      : "readThroughAnalyticsResponseCache({")

    expect(accessIndex).toBeGreaterThan(-1)
    expect(cacheIndex).toBeGreaterThan(accessIndex)
    expect(handler.slice(accessIndex, cacheIndex)).toContain(
      "if (access.error) return access.error"
    )
    if (delegated) {
      expect(handler).toContain("requireAnalyticsAccess(request, { requireUnrestrictedLocations: true })")
      expect(source).toContain('from "@/lib/dashboard/performance-report"')
      expect(handler.slice(cacheIndex)).toContain(`performanceMetricResponse(request, access, "${name}")`)
      expect(handler.slice(0, accessIndex)).not.toMatch(/createServiceClient|readThroughAnalyticsResponseCache|performanceMetricResponse/)
      const helper = aggregateSource.slice(aggregateSource.indexOf("export async function performanceMetricResponse"))
      const helperCacheIndex = helper.indexOf("readThroughAnalyticsResponseCache({")
      expect(helperCacheIndex).toBeGreaterThan(-1)
      expect(helper.slice(helperCacheIndex)).toContain("siteId: scope.siteId")
      expect(helper).toContain("performance:aggregate:v1:${scope.userId}")
      expect(helper.indexOf("createServiceClient(true)")).toBeGreaterThan(helperCacheIndex)
    } else {
      expect(handler.slice(cacheIndex)).toContain("siteId: access.siteId")
    }
  })

  it.each([
    ...Array.from(aggregateMetrics, name => ["performance", name]),
    ["performance", "tokens"],
    ["traffic", "client-conversion"],
    ["traffic", "session-events-combined"],
  ])("%s/%s uses the pagination lock TTL", (group, name) => {
    const source = readFileSync(
      join(process.cwd(), "app", "api", group, name, "route.ts"),
      "utf8"
    )

    expect(group === "performance" && aggregateMetrics.has(name) ? aggregateSource : source)
      .toContain("lockTtlMs: 30_000")
  })
})
