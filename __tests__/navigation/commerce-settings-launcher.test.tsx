import { fireEvent, render, screen, within } from "@testing-library/react"
import { useSearchParams } from "next/navigation"
import { localeMessages } from "@/app/context/locale-catalog"
import NavigationPage from "@/app/navigation/page"
import { getNavKeyForPath } from "@/lib/auth/screen-access"
import { navigateOrAssign } from "@/lib/navigation/stale-router"

jest.mock("@/lib/navigation/stale-router", () => ({ navigateOrAssign: jest.fn() }))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => localeMessages.en[key] ?? key, locale: "en" }),
}))
jest.mock("@/app/context/ScreenAccessContext", () => ({
  useOptionalScreenAccess: () => ({ canAccessNavKey: () => true }),
}))
jest.mock("@/app/components/navigation/use-sidebar-nav-keys", () => ({ useSidebarNavKeys: () => new Set() }))

it("opens Commerce Settings directly from the Settings group in Apps", () => {
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
  render(<NavigationPage />)
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Commerce Settings" } })
  const settings = screen.getByRole("region", { name: "Settings" })
  fireEvent.click(within(settings).getByRole("button", { name: /Commerce Settings/ }))
  expect(navigateOrAssign).toHaveBeenCalledWith(expect.anything(), "/settings?tab=commerce&settingsNav=hidden")
  expect(getNavKeyForPath("/settings", new URLSearchParams("tab=commerce"))).toBe("commerceSettings")
})