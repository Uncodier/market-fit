import { NAVIGATION_AREAS, getNavItemTitle, getInventoryNavKey, isEmployeeProfilePath } from '@/app/config/navigation-areas'
import { localeMessages } from '@/app/context/locale-catalog'

const screens = Object.values(NAVIGATION_AREAS).flatMap(area => area.items)
const screenPaths = [...new Set(screens.map(item => item.href))].sort((a, b) => b.length - a.length)

/** Resolve real sidebar destinations, not menu categories or URL grouping segments. */
export function workspaceScreenRoot(fullPath: string): string | null {
  const pathname = fullPath.split(/[?#]/)[0]
  if (isEmployeeProfilePath(pathname)) return '/organization-chart'
  // Transfer details retain their historical URL, but belong to Transfer Orders,
  // not the stock ledger screen at the exact /inventory/movements path.
  const inventoryKey = getInventoryNavKey(pathname)
  if (inventoryKey) return screens.find(item => item.key === inventoryKey)?.href ?? null
  return screenPaths.find(path => pathname === path || pathname.startsWith(`${path}/`)) ?? null
}

export function workforceScreenTitle(pathname: string, t?: (key: string) => string): string | null {
  if (pathname === '/hr/contracts' || pathname.startsWith('/hr/contracts/')) {
    const key = 'layout.sidebar.contracts'
    const translated = t?.(key)
    return translated && translated !== key ? translated : localeMessages.en[key]
  }
  if (isEmployeeProfilePath(pathname)) {
    const key = 'workforce.employee.title'
    const translated = t?.(key)
    return translated && translated !== key ? translated : localeMessages.en[key]
  }
  const workforceTitle = pathname === '/hr' ? 'hr' : pathname.startsWith('/hr/dossier/') ? 'dossier'
    : pathname === '/attendance/timesheets' ? 'timesheets' : pathname === '/payroll/accounting' ? 'accounting'
    : pathname === '/payroll/settings' ? 'paySettings' : null
  if (workforceTitle) {
    const key = `workforce.shell.${workforceTitle}`
    const translated = t?.(key)
    return translated && translated !== key ? translated : localeMessages.en[key]
  }
  return null
}

export function workspaceScreenTitle(fullPath: string, t?: (key: string) => string): string | null {
  const [pathname, query] = fullPath.split('?')
  const params = new URLSearchParams(query)
  const workforce = workforceScreenTitle(pathname, t)
  if (workforce) return workforce
  if (pathname === '/settings/procurement') {
    const key = 'procurement.navigation.settings'
    const translated = t?.(key)
    return translated && translated !== key ? translated : localeMessages.en[key]
  }
  const candidates = screens.filter(item => item.href === pathname)
  const item = candidates.find(item =>
    (item.settingsTab && item.settingsTab === params.get('tab')) ||
    (item.dashboardTab && item.dashboardTab === params.get('tab')) ||
    (item.robotsMode && item.robotsMode === params.get('mode')))
    ?? candidates.find(item => !item.settingsTab && !item.dashboardTab && !item.robotsMode)
  if (!item) {
    if (pathname === '/settings') {
      const key = 'layout.sidebar.settings'
      const translated = t?.(key)
      return translated && translated !== key ? translated : localeMessages.en[key] || 'Settings'
    }
    return null
  }
  return getNavItemTitle(item, key => {
    const translated = t?.(key)
    return translated && translated !== key ? translated : localeMessages.en[key] ?? key
  })
}