"use client"

import { useOptionalPermissions } from '@/app/context/PermissionContext'
import { isDemoModeActive, isRealSiteId } from '@/lib/demo-utils'

/** Do not expose mutation handles while the selected workspace's capabilities are unknown. */
export function useKanbanEditAccess(siteId?: string) {
  const permissions = useOptionalPermissions()
  return isRealSiteId(siteId) && !isDemoModeActive() && permissions?.siteId === siteId &&
    permissions?.capabilities?.update === true && !permissions.capabilitiesPending && !permissions.verificationIssue
}