import { fireEvent, render, screen, within } from '@testing-library/react'
import '@testing-library/jest-dom'
import NavigationPage from '@/app/navigation/page'
import { findNavigationMenuItem, isNavItemActive, getNavItemTitle } from '@/app/config/navigation-areas'
import { shouldUseLayout, shouldUseWorkspaceProviders } from '@/app/config/routes'
import { CanvasLayers } from '@/app/components/ui/icons'
import { NAV_ITEM_ICON } from '@/app/config/module-visuals'
import { rawLocaleMessages } from '@/app/context/locale-catalog'
import { navigateOrAssign } from '@/lib/navigation/stale-router'

let mockCanvasVisible = true
let mockEditorEnabled = true
jest.mock('@/lib/navigation/stale-router', () => ({ navigateOrAssign: jest.fn() }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => rawLocaleMessages.en[key] ?? key }) }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: () => ({ canDiscoverCanvas: mockCanvasVisible, canAccessNavKey: (key: string) => key !== 'canvases' || (mockCanvasVisible && mockEditorEnabled) }) }))
jest.mock('@/app/components/navigation/use-sidebar-nav-keys', () => ({ useSidebarNavKeys: () => new Set() }))

beforeEach(() => { mockCanvasVisible = true; mockEditorEnabled = true })

test.each([false, true])('opens the Canvas library using its distinct bundled identity (overlay=%s)', isOverlay => {
  render(<NavigationPage isOverlay={isOverlay} />)
  const tile = screen.getByRole('button', { name: /Canvas app icon Canvas/i })
  expect(within(tile).getByRole('img')).toHaveAttribute('src', expect.stringMatching(/\/canvases\.[0-9a-f]{12}\.webp$/))
  expect(screen.getByRole('heading', { name: /marketing/i }).parentElement?.parentElement).toContainElement(tile)
  fireEvent.keyDown(tile, { key: 'Enter' })
  expect(navigateOrAssign).toHaveBeenCalledWith(expect.anything(), '/canvas')
  fireEvent.error(within(tile).getByRole('img'))
  expect(within(tile).getByRole('img', { name: 'Canvas app icon' }).tagName).toBe('SPAN')
})

test.each([false,true])('Canvas remains discoverable by title before editor activation (overlay=%s)', isOverlay => {
  mockEditorEnabled = false
  render(<NavigationPage isOverlay={isOverlay} />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Canvas' } })
  fireEvent.click(screen.getByRole('button', { name: /Canvas app icon Canvas/i }))
  expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), '/canvas')
})

test('disabled Canvas does not hide Content Creator or add another entry', () => {
  mockCanvasVisible = false
  render(<NavigationPage />)
  expect(screen.queryByRole('button', { name: /Canvas app icon/i })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Content Creator/i })).toBeInTheDocument()
})

test('keeps the module under the workspace provider on both routes and independent from Robots', () => {
  const { item } = findNavigationMenuItem('canvases')!
  for (const path of ['/canvas', '/canvas/example']) {
    expect(shouldUseLayout(path)).toBe(true)
    expect(shouldUseWorkspaceProviders(path)).toBe(true)
    expect(isNavItemActive(item, path, new URLSearchParams())).toBe(true)
  }
  expect(isNavItemActive(item, '/robots', new URLSearchParams('mode=imprenta'))).toBe(false)
  expect(NAV_ITEM_ICON[item.key]).toBe(CanvasLayers)
  for (const messages of Object.values(rawLocaleMessages)) {
    expect(messages['layout.sidebar.canvases']).toBeTruthy()
    expect(getNavItemTitle(item, k => messages[k] ?? k)).toBe(messages['layout.sidebar.canvases'])
  }
})