'use client'

import { useOptionalPermissions } from '@/app/context/PermissionContext'
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import { useSite } from '@/app/context/SiteContext'
import { getPayrollContext } from '@/app/payroll/access'

export function useContractsAccess() {
  const { currentSite, requestScope, isLoading } = useSite()
  const access = useOptionalScreenAccess()
  const permissions = useOptionalPermissions()
  const site = currentSite?.id
  const candidate = isLoading ? null : getPayrollContext(access, site, requestScope)
  const isOwner = permissions?.siteId === site && permissions?.capabilities?.role === 'owner'
  const context = candidate && (candidate.demo || (isOwner && access?.canAccessNavKey('contracts'))) ? candidate : null
  return {
    context,
    loading: !context?.demo && (isLoading || access?.screenScopeStatus === 'loading' || permissions?.capabilitiesPending === true),
  }
}