import { fireEvent, render, screen } from '@testing-library/react'
import { usePathname, useSearchParams } from 'next/navigation'
import { ConfigurationSection } from '@/app/components/navigation/ConfigurationSection'
import { ALL_SHORTCUT_ITEMS, prepareSidebarShortcuts } from '@/app/components/navigation/dynamic-shortcut-utils'
import { findNavigationMenuItem, getNavItemTitle } from '@/app/config/navigation-areas'
import { rawLocaleMessages } from '@/app/context/locale-catalog'
import NavigationPage from '@/app/navigation/page'
import { getNavKeyForPath, isScreenBlocked, sanitizeBlockedScreens } from '@/lib/auth/screen-access'
import { navigateOrAssign } from '@/lib/navigation/stale-router'
import { workspaceScreenRoot, workspaceScreenTitle } from '@/lib/navigation/workspace-screen'

const key = 'payrollAccountingSettings'
const tab = 'payroll-accounting'
const href = `/settings?tab=${tab}`
const title = 'Payroll accounting settings'
let mockBlocked: string[] = []

jest.mock('@/app/context/ScreenAccessContext', () => ({
  useOptionalScreenAccess: () => ({ canAccessNavKey: (id: string) => !isScreenBlocked('collaborator', mockBlocked, id) }),
}))
jest.mock('@/app/context/LocalizationContext', () => ({
  useLocalization: () => ({ t: (id: string) => rawLocaleMessages.en[id] ?? id }),
}))
jest.mock('@/app/context/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: false }) }))
jest.mock('@/app/components/settings/BusinessOpenToggle', () => ({ BusinessOpenToggle: () => null }))
jest.mock('@/app/components/navigation/ModuleImage', () => ({ ModuleImage: () => null }))
jest.mock('@/app/components/navigation/use-sidebar-nav-keys', () => ({ useSidebarNavKeys: () => new Set() }))
jest.mock('@/lib/navigation/stale-router', () => ({
  ...jest.requireActual('@/lib/navigation/stale-router'), navigateOrAssign: jest.fn(),
}))

function setTab(value: string) {
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams({ tab: value }) as ReturnType<typeof useSearchParams>)
}

beforeEach(() => {
  mockBlocked = []
  jest.mocked(usePathname).mockReturnValue('/settings')
  setTab(tab)
})

test('registers a translated Settings destination without creating a duplicate dynamic shortcut', () => {
  const entry = findNavigationMenuItem(key)!
  expect(entry).toMatchObject({ area: 'settings', item: { href: '/settings', settingsTab: tab, parentScreenKey: 'payroll' } })
  expect(workspaceScreenRoot(href)).toBe('/settings')
  for (const messages of Object.values(rawLocaleMessages)) {
    const label = messages[`layout.sidebar.${key}`]
    const t = (id: string) => messages[id] ?? id
    expect(label).toBeTruthy()
    expect(messages[`settings.tabs.${tab}`]).toBe(messages['layout.sidebar.payroll'])
    expect(messages['settings.tabs.payroll-calendar']).not.toBe(messages[`settings.tabs.${tab}`])
    expect(getNavItemTitle(entry.item, t)).toBe(label)
    expect(workspaceScreenTitle(href, t)).toBe(label)
  }
  expect(ALL_SHORTCUT_ITEMS.map(item => item.key)).not.toContain(key)
  expect(prepareSidebarShortcuts([{ id: key, pinned: true }, { id: 'custom', href, isCustom: true, pinned: true }]))
    .toEqual(prepareSidebarShortcuts([]))
})

test('blocks by the exact screen or Payroll parent, not by the shared Settings pathname', () => {
  expect(sanitizeBlockedScreens([key])).toEqual([key])
  const resolved = getNavKeyForPath('/settings', new URLSearchParams({ tab }))
  expect(resolved).toBe(key)
  for (const block of [key, 'payroll']) expect(isScreenBlocked('collaborator', [block], resolved)).toBe(true)
  expect(isScreenBlocked('collaborator', ['settingsGeneral'], resolved)).toBe(false)
  for (const sibling of ['', 'general', 'team', 'payroll', 'printers']) {
    const siblingKey = getNavKeyForPath('/settings', new URLSearchParams({ tab: sibling }))
    expect(isScreenBlocked('collaborator', [key, 'payroll'], siblingKey)).toBe(false)
  }
  expect(getNavKeyForPath('/payroll/accounting', new URLSearchParams())).toBe('payroll')
  expect(isScreenBlocked('collaborator', [key], 'payroll')).toBe(false)
})

test('opens the canonical tab from the launcher with settings navigation hidden', () => {
  mockBlocked = ['settingsGeneral']
  render(<NavigationPage />)
  fireEvent.click(screen.getByText(title))
  expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), `${href}&settingsNav=hidden`)
})

test('omits payroll accounting from the expanded sidebar even on its active tab', () => {
  render(<ConfigurationSection />)
  expect(screen.getByRole('button', { name: rawLocaleMessages.en['layout.sidebar.settings'] })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.queryByRole('link', { name: title })).not.toBeInTheDocument()
  for (const item of ['integrations', 'billing', 'security']) {
    expect(screen.getByRole('link', { name: rawLocaleMessages.en[`layout.sidebar.${item}`] })).toBeVisible()
  }
})

test.each([key, 'payroll'])('hides the launcher entry when %s is blocked', block => {
  mockBlocked = [block]
  render(<NavigationPage />)
  expect(screen.queryByText(title)).not.toBeInTheDocument()
})