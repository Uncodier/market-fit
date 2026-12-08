'use client'

import { useSite } from '@/app/context/SiteContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { getAttendanceDemo } from '../demo/fixture'
import { getDemoSiteId, isDemoSiteId } from '@/lib/demo-utils'

export function useAttendanceAccess(settings = false) {
  const site = useSite()
  const access = useScreenAccess()
  if (site.workspaceAccessLost || access.screenScopeStatus === 'denied') return { state: 'denied' } as const
  if (site.error || access.screenScopeStatus === 'unavailable') return { state: 'error', retry: site.error ? () => void site.refreshSites() : access.retryScreenScope } as const
  if (site.isLoading) return { state: 'loading' } as const
  const siteId = site.currentSite?.id
  const activeDemo = getDemoSiteId()
  if (!siteId || (activeDemo && activeDemo !== siteId)) return { state: 'denied' } as const
  if (!access.isReady) return { state: 'loading' } as const
  if (!access.canAccessNavKey('attendance') || (settings && !access.canAccessNavKey('attendanceSettings'))) return { state: 'denied' } as const
  if (isDemoSiteId(siteId)) {
    const demo = activeDemo === siteId && getAttendanceDemo(siteId)
    return demo ? { state: 'demo', siteId, demo } as const : { state: 'denied' } as const
  }
  const scope = site.requestScope
  return access.isSiteAdmin && scope?.siteId === siteId ? { state: 'ready', siteId, actorId: scope.actorId } as const : { state: 'denied' } as const
}