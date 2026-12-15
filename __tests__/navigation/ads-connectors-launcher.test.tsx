import { fireEvent, render, screen, within } from "@testing-library/react"
import { useSearchParams } from "next/navigation"
import { catalogIconUrl } from "@/__tests__/fixtures/module-icon-url"
import { ALL_SHORTCUT_ITEMS } from "@/app/components/navigation/dynamic-shortcut-utils"
import { findNavigationMenuItem, isConfigurationNavPath, isNavItemActive } from "@/app/config/navigation-areas"
import { localeMessages } from "@/app/context/locale-catalog"
import NavigationPage from "@/app/navigation/page"
import { ADS_SETTINGS_HREF, ADS_SETTINGS_NAV_KEY } from "@/app/settings/ads-settings-config"
import { getNavKeyForPath, isScreenBlocked } from "@/lib/auth/screen-access"
import { navigateOrAssign } from "@/lib/navigation/stale-router"

let mockBlocks: string[]
jest.mock("@/lib/navigation/stale-router", () => ({ navigateOrAssign: jest.fn() }))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => localeMessages.en[key] ?? key, locale: "en" }),
}))
jest.mock("@/app/context/ScreenAccessContext", () => ({
  useOptionalScreenAccess: () => ({ canAccessNavKey: (key: string) => !isScreenBlocked("collaborator", mockBlocks, key) }),
}))
jest.mock("@/app/components/navigation/use-sidebar-nav-keys", () => ({ useSidebarNavKeys: () => new Set() }))

beforeEach(() => {
  mockBlocks = []
  jest.mocked(navigateOrAssign).mockClear()
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
})

test.each([false, true])("opens Ads Connectors from Apps → Marketing (overlay=%s)", isOverlay => {
  const onClose = jest.fn()
  render(<NavigationPage isOverlay={isOverlay} onClose={isOverlay ? onClose : undefined} />)
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ads Connectors" } })
  const marketing = screen.getByRole("region", { name: "Marketing" })
  const tile = within(marketing).getByRole("button", { name: /Ads Connectors/ })
  expect(within(tile).getByRole("img", { name: "Ads Connectors app icon" })).toHaveAttribute("src", catalogIconUrl(ADS_SETTINGS_NAV_KEY))
  fireEvent.click(tile)
  expect(navigateOrAssign).toHaveBeenCalledWith(expect.anything(), `${ADS_SETTINGS_HREF}&settingsNav=hidden`)
  expect(onClose).toHaveBeenCalledTimes(isOverlay ? 1 : 0)
})

test.each([ADS_SETTINGS_NAV_KEY, "connectors"])("does not advertise Ads Connectors when %s is blocked", key => {
  mockBlocks = [key]
  render(<NavigationPage />)
  expect(screen.queryByRole("button", { name: /Ads Connectors/ })).not.toBeInTheDocument()
})

test("uses the Settings deep link as its active and pinnable Marketing shortcut", () => {
  const entry = findNavigationMenuItem(ADS_SETTINGS_NAV_KEY)!
  const params = new URLSearchParams("tab=ads-connectors")
  expect(entry.area).toBe("marketing")
  expect(ALL_SHORTCUT_ITEMS).toContainEqual({ ...entry.item, area: "marketing" })
  expect(isNavItemActive(entry.item, "/settings", params)).toBe(true)
  expect(isConfigurationNavPath("/settings", params)).toBe(false)
  expect(getNavKeyForPath("/settings", params)).toBe(ADS_SETTINGS_NAV_KEY)
})