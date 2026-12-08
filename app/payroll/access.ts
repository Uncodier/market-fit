import type { useScreenAccess } from '@/app/context/ScreenAccessContext'
import type { WorkspaceRequestScope } from '@/app/context/site-types'
import { getWorkforceDemo, type WorkforceDemo } from '@/lib/demo-data/workforce'
import { getDemoSiteId } from '@/lib/demo-utils'
export type PayrollContext = { site: string; actor: string; demo?: WorkforceDemo }

export const payrollSettingsHref = '/settings?tab=payroll'
export const payrollAccountingSettingsHref = '/settings?tab=payroll-accounting'

// UI admission only. Payroll RPCs authorize the current unrestricted owner on every request.
export function getPayrollContext(access: ReturnType<typeof useScreenAccess> | null, site: string | undefined, scope?: WorkspaceRequestScope | null): PayrollContext | null {
  if (!site) return null
  const selectedDemo = getDemoSiteId()
  if (selectedDemo || site.startsWith('demo-')) {
    // Do not fall through to live reads while the site provider catches up to demo selection.
    if (selectedDemo !== site) return null
    const demo = getWorkforceDemo(site)
    return demo ? { site, actor: 'demo-viewer', demo } : null
  }
  if (!access?.isReady || !access.isSiteAdmin || !scope?.actorId || scope.siteId !== site || !access.canAccessNavKey('payroll')) return null
  return { site, actor: scope.actorId }
}