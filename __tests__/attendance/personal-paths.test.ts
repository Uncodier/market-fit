import { shouldUseLayout, shouldUseWorkspaceProviders } from '@/app/config/routes'
import { getWorkspaceSiteRedirect, shouldClearDemoCookieOnPath } from '@/lib/auth/workspace-site-redirect'
import { findNavigationMenuItem } from '@/app/config/navigation-areas'

it('a personal attendance account can open its clock without any workspace membership',()=>{
  for(const pathname of ['/clock','/clock/live','/clock/statements']) {
    expect(shouldUseLayout(pathname)).toBe(false)
    expect(shouldUseWorkspaceProviders(pathname)).toBe(false)
    expect(shouldClearDemoCookieOnPath(pathname)).toBe(true)
    expect(getWorkspaceSiteRedirect({ pathname,isDemoMode:false,hasValidSession:true,realSiteCount:0,hasRealCurrentSite:false })).toBeNull()
  }
  expect(shouldClearDemoCookieOnPath('/clockwork')).toBe(false)
})

it.each([['attendance','/attendance'],['organizationChart','/organization-chart'],['payroll','/payroll']])('links %s to the workspace, not the employee clock',(key,path)=>{
  expect(findNavigationMenuItem(key)?.item.href).toBe(path)
  expect(shouldUseLayout(path)).toBe(true)
})