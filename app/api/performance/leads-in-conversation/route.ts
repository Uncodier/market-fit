import { NextRequest } from "next/server"
import { requireAnalyticsAccess } from "@/lib/auth/api-analytics-access"
import { performanceMetricResponse } from "@/lib/dashboard/performance-report"

export async function GET(request: NextRequest) {
  const access = await requireAnalyticsAccess(request, { requireUnrestrictedLocations: true })
  if (access.error) return access.error
  return performanceMetricResponse(request, access, "leads-in-conversation")
}
