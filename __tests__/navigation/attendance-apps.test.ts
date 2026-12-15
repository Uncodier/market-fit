import {
  findNavigationMenuItem, getNavItemTitle, isAreaActive, isConfigurationNavPath, isNavItemActive,
} from '@/app/config/navigation-areas'
import { shouldUseLayout, shouldUseWorkspaceProviders } from '@/app/config/routes'
import { rawLocaleMessages } from '@/app/context/locale-catalog'
import { getWorkspaceSiteRedirect } from '@/lib/auth/workspace-site-redirect'
import {
  FALLBACK_ALLOWED_PATH, firstAllowedNavHref, getKnownNavKeys, getNavKeyForPath,
  isAlwaysAllowedPath, isScreenBlocked, sanitizeBlockedScreens,
} from '@/lib/auth/screen-access'
import { workspaceScreenRoot, workspaceScreenTitle } from '@/lib/navigation/workspace-screen'

const apps = [
  { key: 'attendance', path: '/attendance', area: 'hr' },
  { key: 'attendanceSettings', path: '/attendance/settings', area: 'settings' },
] as const
const params = new URLSearchParams('artifact=true')

describe.each(apps)('$path', ({ key, path, area }) => {
  it('is a separate launcher and header destination in a site workspace', () => {
    const entry = findNavigationMenuItem(key)!
    expect(entry.area).toBe(area)
    expect(entry.item.href).toBe(path)
    expect(getNavKeyForPath(path, params)).toBe(key)
    expect(isNavItemActive(findNavigationMenuItem('attendance')!.item, path, params)).toBe(key === 'attendance')
    expect(isAreaActive('hr', path, params)).toBe(area === 'hr')
    expect(isAreaActive('operations', path, params)).toBe(false)
    expect(isConfigurationNavPath(path)).toBe(area === 'settings')
    expect(workspaceScreenRoot(path)).toBe(path)
    for (const messages of Object.values(rawLocaleMessages)) {
      const title = messages[`layout.sidebar.${key}`]
      expect(title).toBeTruthy()
      const t = (messageKey: string) => messages[messageKey] ?? messageKey
      expect(getNavItemTitle(entry.item, t)).toBe(title)
      expect(workspaceScreenTitle(path, t)).toBe(title)
    }
    expect(shouldUseLayout(path)).toBe(true)
    expect(shouldUseWorkspaceProviders(path)).toBe(true)
    expect(isAlwaysAllowedPath(path)).toBe(false)
    expect(getWorkspaceSiteRedirect({ pathname: path, isDemoMode: false, hasValidSession: true,
      realSiteCount: 0, hasRealCurrentSite: false })).toBe('/projects')
  })

})

it.each([
  '/attendance?view=shifts', '/attendance?view=corrections',
  '/attendance/open-shifts', '/attendance/corrections',
])('selects the parent Attendance screen for %s', href => {
  const { pathname, searchParams } = new URL(href, 'https://example.test')
  const key = getNavKeyForPath(pathname, searchParams)
  expect(key).toBe('attendance')
  expect(workspaceScreenRoot(href)).toBe('/attendance')
  expect(isNavItemActive(findNavigationMenuItem('attendance')!.item, pathname, searchParams)).toBe(true)
  expect(isScreenBlocked('collaborator', ['attendance'], key)).toBe(true)
  expect(isScreenBlocked('collaborator', ['attendanceSettings'], key)).toBe(false)
})

it('keeps settings independently blockable but subject to an Attendance block', () => {
  expect(sanitizeBlockedScreens(['attendanceOpenShifts', 'attendanceCorrections', 'attendanceSettings', 'attendance']))
    .toEqual(['attendanceSettings', 'attendance'])
  for (const role of ['marketing', 'collaborator']) {
    expect(isScreenBlocked(role, ['attendance'], 'attendanceSettings')).toBe(true)
    expect(isScreenBlocked(role, ['attendanceSettings'], 'attendanceSettings')).toBe(true)
    expect(isScreenBlocked(role, ['attendanceSettings'], 'attendance')).toBe(false)
  }
  for (const role of ['owner', 'admin']) expect(isScreenBlocked(role, ['attendance'], 'attendanceSettings')).toBe(false)
})

it('does not redirect to an inherited block or detach the timesheet review from Attendance', () => {
  const blockedExceptSettings = [...getKnownNavKeys()].filter(key => key !== 'attendanceSettings')
  expect(firstAllowedNavHref('collaborator', blockedExceptSettings)).toBe(FALLBACK_ALLOWED_PATH)
  expect(getNavKeyForPath('/attendance/timesheets', params)).toBe('attendance')
  expect(getNavKeyForPath('/attendance/settings-other', params)).toBe('attendance')
})