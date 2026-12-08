import { readFileSync } from "fs"
import path from "path"
import { fireEvent, render, screen } from "@testing-library/react"
import { usePathname, useSearchParams } from "next/navigation"
import { Sidebar } from "@/app/components/navigation/Sidebar"
import LayoutClient from "@/app/layout-client"
import { LayoutProvider } from "@/app/context/LayoutContext"
import { DynamicShortcuts } from '@/app/components/navigation/DynamicShortcuts'
import { NotificationBadge } from '@/app/components/navigation/NotificationBadge'
import { OnboardingProgressWidget } from '@/app/components/navigation/OnboardingProgressWidget'
import { StartupTrialWidget } from '@/app/components/navigation/StartupTrialWidget'

jest.mock("next/dynamic", () => ({
  __esModule: true,
  default: () => () => null,
}))

jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => key }),
}))

let mockMobile = true
jest.mock("@/app/hooks/use-mobile-view", () => ({ useMobileViewport: () => mockMobile }))
jest.mock("@/app/workspace-preview/WorkspaceStartupBoundary", () => ({
  useWorkspaceStartup: () => null,
  WorkspaceStartupBoundary: ({ children }: React.PropsWithChildren) => children,
  WorkspaceStartupContent: ({ children }: React.PropsWithChildren) => children,
}))
jest.mock("@/app/notifications/context/NotificationsContext", () => ({
  NotificationsProvider: ({ children }: React.PropsWithChildren) => children,
}))
jest.mock("@/app/components/onboarding/GuidedTour", () => ({ GuidedTour: () => null }))
jest.mock("@/app/components/navigation/ScreenAccessRedirect", () => ({ ScreenAccessRedirect: () => null }))
jest.mock("@/app/components/navigation/MobileWorkspaceNavigation", () => ({ MobileWorkspaceNavigation: () => null }))
jest.mock("@/app/components/navigation/PosTopBarActions", () => ({ PosTopBarActions: () => null }))
jest.mock("@/app/components/navigation/PosTopBarSync", () => ({ PosTopBarSync: () => null }))
jest.mock("@/app/hooks/use-prevent-refresh", () => ({ usePageRefreshPrevention: jest.fn() }))
jest.mock("@/app/hooks/use-wake-session-refresh", () => ({ useWakeSessionRefresh: jest.fn() }))
jest.mock("@/app/hooks/use-navigation-feedback", () => ({ useNavigationFeedback: jest.fn() }))
jest.mock("@/app/hooks/use-artifact-router-patch", () => ({ useArtifactRouterPatch: jest.fn() }))
jest.mock("@/app/hooks/use-breadcrumb-history", () => ({
  useNavigationHistory: () => ({ items: [], navigateTo: jest.fn(), hasHistory: false }),
}))

jest.mock("@/app/hooks/use-auth", () => ({
  useAuth: () => ({ user: null }),
}))

jest.mock("@/app/components/navigation/NavigationLink", () => {
  const { forwardRef } = jest.requireActual<typeof import("react")>("react")
  return {
    NavigationLink: forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(
      function NavigationLink(props, ref) {
        return <a ref={ref} {...props} />
      },
    ),
  }
})

jest.mock("@/app/components/navigation/SiteSelector", () => ({ SiteSelector: () => <div data-testid="site-selector" /> }))
jest.mock("@/app/components/navigation/ConfigurationSection", () => ({ ConfigurationSection: () => null }))
jest.mock("@/app/components/navigation/NotificationBadge", () => ({ NotificationBadge: jest.fn(() => null) }))
jest.mock("@/app/components/navigation/RobotsBadge", () => ({ RobotsBadge: () => null }))
jest.mock("@/app/components/navigation/DynamicShortcuts", () => ({
  DynamicShortcuts: jest.fn(({ fixedShortcuts }: { fixedShortcuts: React.ReactNode }) => fixedShortcuts),
}))
jest.mock("@/app/components/navigation/OnboardingProgressWidget", () => ({ OnboardingProgressWidget: jest.fn(() => null) }))
jest.mock("@/app/components/navigation/StartupTrialWidget", () => ({ StartupTrialWidget: jest.fn(() => null) }))
jest.mock("@/app/components/navigation/CreditsWidget", () => ({ CreditsWidget: () => null }))

const layoutSource = readFileSync(path.join(process.cwd(), "app/layout-client.tsx"), "utf8")
const layoutSidebarClassName = layoutSource.match(/<Sidebar\b[\s\S]*?className="([^"]+)"/)?.[1]

function renderMobileSidebar(isCollapsed = false) {
  const result = render(
    <Sidebar
      isCollapsed={isCollapsed}
      isMobileOpen
      className={layoutSidebarClassName}
    />,
    { wrapper: LayoutProvider },
  )
  const sidebar = result.container.querySelector("[data-collapsed]") as HTMLElement
  return { ...result, sidebar }
}

function workspace() {
  return <LayoutProvider><LayoutClient><div>Workspace content</div></LayoutClient></LayoutProvider>
}

describe("mobile sidebar viewport", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockMobile = true
    jest.mocked(usePathname).mockReturnValue("/robots")
    jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
  })

  it("opens the existing sidebar from the top-bar menu beside the Makinari mark", () => {
    const view = render(workspace())
    const trigger = screen.getByRole("button", { name: "common.openMenu" })
    expect(trigger.querySelector(".topbar-menu-icon > svg")).toBeInTheDocument()
    const brand = screen.getByRole("link", { name: "Makinari Logo" })
    expect(brand).toHaveAttribute("href", "/robots")
    expect(brand.querySelector("svg")).toBeInTheDocument()
    expect(trigger.compareDocumentPosition(brand)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    const sidebar = document.getElementById(trigger.getAttribute("aria-controls")!)
    expect(sidebar).toHaveClass("!hidden", "md:!flex")
    expect(trigger).toHaveAttribute("aria-expanded", "false")

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute("aria-expanded", "true")
    expect(sidebar).not.toHaveClass("!hidden")
    expect(sidebar).toHaveClass("w-80", "max-md:max-w-[calc(100%-2.75rem)]", "max-md:z-[230]")
    expect(sidebar).not.toContainElement(brand)
    expect(screen.getByRole("link", { name: "Makinari Logo" })).toBe(brand)
    const apps = screen.getByRole("link", { name: /Apps/ })
    expect(apps).toHaveAttribute("href", "/navigation")
    expect(apps).toHaveClass("h-[71px]", "min-h-0", "w-full")
    expect(apps).not.toHaveClass("max-md:min-h-[5.5rem]")

    expect(screen.queryByRole("button", { name: "common.close" })).not.toBeInTheDocument()
    fireEvent.click(view.container.querySelector("[data-mobile-sidebar-backdrop]")!)
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    fireEvent.click(trigger)
    fireEvent.keyDown(document, { key: "Escape" })
    expect(trigger).toHaveAttribute("aria-expanded", "false")

    fireEvent.click(trigger)
    jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams("mode=workflow") as ReturnType<typeof useSearchParams>)
    view.rerender(workspace())
    expect(trigger).toHaveAttribute("aria-expanded", "false")

    fireEvent.click(trigger)
    mockMobile = false
    view.rerender(workspace())
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    expect(sidebar).toHaveClass("md:!flex")
  })

  it("keeps mobile shortcut tracking mounted without starting hidden badge or widget readers", () => {
    const props = { isCollapsed: false, desktopVisible: false, isMobile: true }
    const view = render(<Sidebar {...props} />, { wrapper: LayoutProvider })
    expect(jest.mocked(DynamicShortcuts).mock.calls[0]?.[0]).toMatchObject({ isMobile: true })
    for (const reader of [NotificationBadge, OnboardingProgressWidget, StartupTrialWidget]) expect(reader).not.toHaveBeenCalled()
    view.rerender(<Sidebar {...props} isMobileOpen />)
    expect(DynamicShortcuts).toHaveBeenCalled(); expect(NotificationBadge).toHaveBeenCalled()
    expect(OnboardingProgressWidget).not.toHaveBeenCalled(); expect(StartupTrialWidget).not.toHaveBeenCalled()
    view.rerender(<Sidebar {...props} desktopVisible isMobile={false} />)
    expect(OnboardingProgressWidget).toHaveBeenCalled(); expect(StartupTrialWidget).toHaveBeenCalled()
  })

  it("keeps Content Creator and Workflows fixed only on desktop", () => {
    const { rerender } = renderMobileSidebar()
    expect(screen.getByRole("link", { name: /layout\.sidebar\.agents/ })).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /layout\.sidebar\.(imprenta|workflows)/ })).not.toBeInTheDocument()

    rerender(<Sidebar isCollapsed={false} />)
    expect(screen.getByRole("link", { name: /layout\.sidebar\.imprenta/ })).toHaveAttribute("href", "/robots?mode=imprenta")
    expect(screen.getByRole("link", { name: /layout\.sidebar\.workflows/ })).toHaveAttribute("href", "/robots?mode=workflow")
  })

  it("keeps the dynamic viewport height with the actual workspace layout classes", () => {
    expect(layoutSidebarClassName).toBeDefined()
    const { sidebar } = renderMobileSidebar()

    expect(sidebar).toHaveClass("h-[100dvh]")
    expect(sidebar).not.toHaveClass("h-screen")
  })

  it("allows the entire mobile menu to scroll without clipping its footer", () => {
    const { sidebar } = renderMobileSidebar()

    expect(sidebar).toHaveClass("overflow-y-auto", "overflow-x-hidden", "overscroll-y-contain")
    expect(sidebar).not.toHaveClass("overflow-hidden")
    for (const name of ["layout.sidebar.agents", "layout.sidebar.notifications", "layout.sidebar.account"]) {
      const link = screen.getByRole("link", { name: new RegExp(name) })
      expect(link.closest(".overflow-y-auto")).toBe(sidebar)
    }
  })

  it("keeps central scrolling on desktop but avoids a nested mobile scroll area", () => {
    const { sidebar } = renderMobileSidebar()
    const mainMenu = sidebar.querySelector("[data-sidebar-shortcut-viewport]")

    expect(sidebar).toHaveClass("md:overflow-hidden")
    expect(mainMenu).toHaveClass("shrink-0", "overflow-visible", "md:min-h-0", "md:shrink", "md:overflow-y-auto")
    expect(mainMenu).not.toHaveClass("overflow-y-auto")
  })

  it("reserves bottom safe-area space and expands the mobile menu even when desktop is collapsed", () => {
    const { sidebar } = renderMobileSidebar(true)
    const account = screen.getByRole("link", { name: /layout\.sidebar\.account/ })
    const footer = account.closest(".flex-none")

    expect(sidebar).toHaveAttribute("data-collapsed", "false")
    expect(footer).toHaveClass("pb-[env(safe-area-inset-bottom,0px)]", "md:pb-0")
    expect(screen.getByTestId("site-selector").parentElement).toHaveClass("flex-none")
  })
})

describe("desktop sidebar rail", () => {
  beforeEach(() => {
    mockMobile = false
    localStorage.clear()
    jest.mocked(usePathname).mockReturnValue("/robots")
    jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
  })

  it("starts with the site selector and places the compact brand directly before the breadcrumb", () => {
    jest.mocked(usePathname).mockReturnValue("/dashboard")
    render(workspace())

    const brand = screen.getByRole("link", { name: "Makinari Logo" })
    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" })
    const sidebar = document.getElementById("workspace-sidebar")!
    expect(brand.nextElementSibling).toBe(breadcrumb)
    expect(brand.querySelector("svg")).toBeInTheDocument()
    const apps = screen.getByRole("link", { name: /Apps/ })
    const siteSection = screen.getByTestId("site-selector").parentElement!
    expect(sidebar.firstElementChild).toBe(siteSection)
    const appsSection = siteSection.nextElementSibling
    expect(appsSection).toContainElement(apps)
    expect(appsSection).toHaveClass("flex-none")
    expect(apps).toHaveClass("h-[71px]", "min-h-0", "w-full", "items-center", "border-b")
    expect(apps).not.toHaveClass("h-10", "rounded-xl")
    expect(apps.style.height).toBe("")
    expect(siteSection).toHaveClass("flex-none", "after:absolute", "after:bottom-0", "after:h-px")
    expect(siteSection).not.toHaveClass("border-b", "px-4")
    expect(appsSection?.nextElementSibling).toHaveAttribute("data-sidebar-shortcut-viewport")
  })

  it.each([null, "hidden", "compact", "expanded"])("keeps the compact rail visible with saved mode %s", (mode) => {
    if (mode !== null) localStorage.setItem("workspaceSidebarMode", mode)
    const { container } = render(workspace())
    const sidebar = document.getElementById("workspace-sidebar")!
    const content = screen.getByText("Workspace content").closest("main")!.parentElement

    expect(sidebar).toHaveAttribute("data-collapsed", "true")
    expect(sidebar).toHaveClass("md:!flex", "md:w-16")
    expect(sidebar).not.toHaveAttribute("inert")
    expect(sidebar).not.toHaveClass("-translate-x-full")
    expect(screen.queryByRole("button", { name: /pin compact sidebar|expand sidebar|auto-hide sidebar/i })).not.toBeInTheDocument()
    expect(content).toHaveStyle({ paddingLeft: "64px" })
    expect(container.querySelector("[data-topbar]")).toHaveStyle({ paddingLeft: "64px" })
  })
})