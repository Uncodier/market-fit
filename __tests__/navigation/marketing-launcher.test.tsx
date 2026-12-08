import { fireEvent, render, screen, within } from '@testing-library/react'
import { catalogIconUrl } from '@/__tests__/fixtures/module-icon-url'
import { Monitor } from '@/app/components/ui/icons'
import { NAV_ITEM_ICON } from '@/app/config/module-visuals'
import { findNavigationMenuItem, getNavItemTitle } from '@/app/config/navigation-areas'
import { shouldUseLayout, shouldUseWorkspaceProviders } from '@/app/config/routes'
import { rawLocaleMessages } from '@/app/context/locale-catalog'
import NavigationPage from '@/app/navigation/page'
import { isScreenBlocked } from '@/lib/auth/screen-access'
import { navigateOrAssign } from '@/lib/navigation/stale-router'

let mockBlocks: string[] = []
jest.mock('@/lib/navigation/stale-router', () => ({ navigateOrAssign: jest.fn() }))
jest.mock('@/app/context/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key: string) => rawLocaleMessages.fr[key] ?? key }),
}))
jest.mock('@/app/context/ScreenAccessContext', () => ({
  useOptionalScreenAccess: () => ({ canAccessNavKey: (key: string) => !isScreenBlocked('collaborator', mockBlocks, key) }),
}))
jest.mock('@/app/components/navigation/use-sidebar-nav-keys', () => ({ useSidebarNavKeys: () => new Set() }))

beforeEach(() => { mockBlocks = [] })

test.each([false, true])('opens the translated Marketing shortcut (overlay=%s)', isOverlay => {
  render(<NavigationPage isOverlay={isOverlay} />)
  const tile = screen.getByRole('button', { name: /Prompteur/ })
  const marketing = screen.getByRole('heading', { name: /^marketing$/i }).parentElement!.parentElement!
  expect(marketing).toContainElement(tile)
  expect(within(tile).getByRole('img')).toHaveAttribute('src', catalogIconUrl('teleprompter'))
  fireEvent.click(tile)
  expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), '/teleprompter')
})

test.each(['content', 'teleprompter'])('omits the shortcut when %s is blocked', blocked => {
  mockBlocks = [blocked]
  render(<NavigationPage />)
  expect(screen.queryByRole('button', { name: /Prompteur/ })).not.toBeInTheDocument()
})

test('provides a label and compact navigation icon in every supported locale', () => {
  const { item } = findNavigationMenuItem('teleprompter')!
  expect(NAV_ITEM_ICON[item.key]).toBe(Monitor)
  expect(getNavItemTitle(item, key => key)).toBe('Teleprompter')
  for (const messages of Object.values(rawLocaleMessages)) {
    const title = messages['layout.sidebar.teleprompter']
    expect(title).toBeTruthy()
    expect(getNavItemTitle(item, key => messages[key] ?? key)).toBe(title)
  }
})

test('keeps full-screen routes in the workspace access scope without adding the sidebar', () => {
  for (const path of ['/teleprompter', '/teleprompter/script-id']) {
    expect(shouldUseWorkspaceProviders(path)).toBe(true)
    expect(shouldUseLayout(path)).toBe(false)
  }
  expect(shouldUseWorkspaceProviders('/teleprompter-other')).toBe(false)
})