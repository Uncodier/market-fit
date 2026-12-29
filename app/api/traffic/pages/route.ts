import { NextRequest, NextResponse } from "next/server"
import { requireAnalyticsAccess } from "@/lib/auth/api-analytics-access"
import { createServiceClient } from "@/lib/supabase/server"
import { readThroughAnalyticsResponseCache } from "@/lib/redis/analytics-response-cache"
import { buildBreakdown } from "@/lib/traffic/breakdowns"
import { resolveTrafficLabels } from "@/lib/traffic/entity-labels"
import { loadTrafficSessions } from "@/lib/traffic/session-loader"
import { rejectTrafficSegmentFilter, trafficReportError } from "@/lib/traffic/report-response"

export async function GET(request: NextRequest) {
  const access = await requireAnalyticsAccess(request)
  if (access.error) return access.error
  const segmentError = rejectTrafficSegmentFilter(request)
  if (segmentError) return segmentError

  return readThroughAnalyticsResponseCache({
    request,
    namespace: `traffic:pages:v4:${access.userId}`,
    siteId: access.siteId,
    lockTtlMs: 30_000,
    load: async () => {
      try {
        const database = await createServiceClient(true)
        const sessions = await loadTrafficSessions(database, access, "landing_url,current_url,custom_data")
        const rows = buildBreakdown(sessions, "pages")
        const data = await resolveTrafficLabels(rows, access.siteId, { kind: "pages" })
        return NextResponse.json({ data })
      } catch (error) {
        return trafficReportError(error, "pages")
      }
    },
  })
}