import { useOptionalSite } from "@/app/context/SiteContext"
import { useWorkspaceAccessSnapshot } from "@/app/context/WorkspaceAccessSnapshot"
import { isAdminScreenRole } from "@/lib/auth/screen-access"
import { isDemoModeActive, isRealSiteId } from "@/lib/demo-utils"

/** Presentation gate only. The RPC must independently authorize the manager and resource. */
export function useRecordShareManagerScope(siteId: string) {
  const site = useOptionalSite()
  const scope = useWorkspaceAccessSnapshot()
  if (!isRealSiteId(siteId) || isDemoModeActive() || site?.isLoading || site?.error || site?.workspaceAccessLost ||
    site?.currentSite?.id !== siteId || !scope?.actor || scope.siteId !== siteId || scope.read?.status !== "ready" ||
    scope.read.locationRestricted || scope.read.blockedScreens.includes("records") || !isAdminScreenRole(scope.read.role)) return null
  return `${scope.actor}:${siteId}`
}