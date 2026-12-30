import type { requireSiteAccess } from '@/lib/auth/api-site-access'
import { isScreenBlocked } from '@/lib/auth/screen-access'
import { userCanOnSite } from '@/lib/permissions/site-access'
import { readWorkspaceScreenScope } from '@/lib/permissions/workspace-screen-scope'

type Access = Extract<Awaited<ReturnType<typeof requireSiteAccess>>, { userId: string }>

export async function canConfigureAsk({ supabase, userId, role }: Access, site: string) {
  const [scope, update] = await Promise.all([
    readWorkspaceScreenScope(supabase, userId, site, AbortSignal.timeout(8000)),
    userCanOnSite(supabase, site, 'update'),
  ])
  return update && (scope.status === 'ready' || scope.status === 'legacy') &&
    !(scope.status === 'ready' && scope.locationRestricted) && !isScreenBlocked(role, scope.blockedScreens, 'aiWorkspace')
}