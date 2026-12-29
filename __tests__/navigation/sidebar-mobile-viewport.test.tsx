import { readFileSync } from "fs"
import path from "path"
import { fireEvent, render, screen } from "@testing-library/react"
import { renderToString } from 'react-dom/server.node'
import { usePathname, useSearchParams } from "next/navigation"
import { Sidebar } from "@/app/components/navigation/Sidebar"
import LayoutClient from "@/app/layout-client"
import { AssistantLayout } from "@/app/components/screen-assistant/AssistantLayout"
import { LayoutProvider } from "@/app/context/LayoutContext"
import { WORKSPACE_SIDEBAR_MODE_KEY } from "@/app/components/navigation/workspace-sidebar-mode"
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

function movePointer(clientX: number, pointerType = "mouse", buttons = 0) {
  const event = new MouseEvent("pointermove", { clientX, buttons })
  Object.defineProperty(event, "pointerType", { value: pointerType })
  fireEvent(window, event)
}

describe("mobile sidebar viewport", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    localStorage.removeItem(WORKSPACE_SIDEBAR_MODE_KEY)
    mockMobile = true
    jest.mocked(usePathname).mockReturnValue("/robots")
    jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
  })

  it.each([390, 1200])('retains the workspace topbar and its inset with Assistant open at %i px', width => {
    mockMobile = width < 768
    jest.mocked(usePathname).mockReturnValue('/canvas')
    const size = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width, top: 64 } as DOMRect)
    try {
      const view = render(<LayoutProvider><LayoutClient>
        <AssistantLayout paneKey="canvas" body="Conversation">Editor</AssistantLayout>
      </LayoutClient></LayoutProvider>)
      const bar = view.container.querySelector('[data-topbar]')
      expect(bar).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: 'Assistant' }))
      expect(view.container.querySelector('[data-topbar]')).toBe(bar)
      expect(screen.getByRole('main').closest('[data-workspace-chrome]')).toHaveAttribute('data-workspace-chrome', 'standard')
      expect(bar).toHaveClass('h-[var(--topbar-height)]')
      expect(screen.getByRole(mockMobile ? 'dialog' : 'complementary', { name: 'Robots assistant' })).toBeVisible()
      if (mockMobile) {
        const menu = screen.getByRole('button', { name: 'common.openMenu' })
        fireEvent.click(menu); expect(menu).toHaveAttribute('aria-expanded', 'true')
      }
    } finally { size.mockRestore() }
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
    expect(apps).toHaveClass("h-[var(--workspace-header-height)]", "min-h-0", "w-full")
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

describe("desktop sidebar auto-hide", () => {
  beforeEach(() => {
    mockMobile = false
    localStorage.clear()
    jest.mocked(usePathname).mockReturnValue("/robots")
    jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
  })

  it("places the full wordmark after the sidebar toggle and before the breadcrumb", () => {
    localStorage.setItem(WORKSPACE_SIDEBAR_MODE_KEY, "expanded")
    jest.mocked(usePathname).mockReturnValue("/dashboard")
    render(workspace())

    const trigger = screen.getByRole("button", { name: "Auto-hide sidebar" })
    const brand = screen.getByRole("link", { name: "Makinari Logo" })
    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" })
    const sidebar = document.getElementById("workspace-sidebar")!
    expect(trigger.nextElementSibling).toBe(brand)
    expect(brand.nextElementSibling).toBe(breadcrumb)
    expect(brand.querySelector("img")).toHaveAttribute("src", "/images/combination_mark.png")
    const apps = screen.getByRole("link", { name: /Apps/ })
    const siteSection = screen.getByTestId("site-selector").parentElement!
    expect(sidebar.firstElementChild).toBe(siteSection)
    const appsSection = siteSection.nextElementSibling
    expect(appsSection).toContainElement(apps)
    expect(appsSection).toHaveClass("flex-none")
    expect(apps).toHaveClass("h-[var(--workspace-header-height)]", "min-h-0", "w-full", "pl-5", "pr-6", "items-center", "border-b")
    expect(apps).not.toHaveClass("h-10", "rounded-xl")
    expect(apps.style.height).toBe("")
    expect(siteSection).toHaveClass("flex-none", "after:absolute", "after:bottom-0", "after:h-px")
    expect(siteSection).not.toHaveClass("border-b", "px-4")
    expect(appsSection?.nextElementSibling).toHaveAttribute("data-sidebar-shortcut-viewport")

    fireEvent.click(trigger)
    expect(brand.querySelector("svg")).toBeInTheDocument()
  })

  it("reveals the compact blur overlay at the edge without reserving space", () => {
    localStorage.setItem("sidebarCollapsed", "false")
    render(workspace())
    const sidebar = document.getElementById("workspace-sidebar")!
    const content = screen.getByText("Workspace content").closest("main")!.parentElement
    expect(sidebar).toHaveAttribute("data-sidebar-mode", "hidden")
    expect(sidebar).toHaveAttribute("inert")
    expect(sidebar).toHaveClass("-translate-x-full", "pointer-events-none")
    expect(content).toHaveStyle({ paddingLeft: "0px" })
    movePointer(12)
    movePointer(2, "touch")
    movePointer(2, "mouse", 1)
    expect(sidebar).toHaveAttribute("inert")

    movePointer(2)
    expect(sidebar).not.toHaveAttribute("inert")
    expect(sidebar).toHaveClass("md:w-16", "backdrop-blur-[5px]")
    movePointer(42)
    expect(sidebar).not.toHaveAttribute("inert")
    expect(content).toHaveStyle({ paddingLeft: "0px" })
    expect(localStorage.getItem(WORKSPACE_SIDEBAR_MODE_KEY)).toBe("hidden")

    movePointer(65)
    expect(sidebar).toHaveAttribute("inert")
    movePointer(2)
    fireEvent(window, new MouseEvent("pointerout"))
    expect(sidebar).toHaveAttribute("inert")
  })

  it("keeps the sidebar toggle only in the top bar when the hover preview opens", () => {
    render(workspace())
    const sidebar = document.getElementById("workspace-sidebar")!
    movePointer(2)
    expect(sidebar.firstElementChild).toBe(screen.getByTestId("site-selector").parentElement)
    const toggle = screen.getByRole("button", { name: "Pin compact sidebar" })
    const topBar = toggle.closest("[data-topbar]")!
    expect(topBar).toHaveStyle({ paddingLeft: "0px" })
    movePointer(90)
    fireEvent.click(toggle)
    expect(sidebar).toHaveAttribute("data-sidebar-mode", "compact")
    expect(topBar).toHaveStyle({ paddingLeft: "64px" })
    expect(sidebar).not.toHaveAttribute("inert")
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }))
    expect(sidebar).toHaveAttribute("data-sidebar-mode", "expanded")
    expect(topBar).toHaveStyle({ paddingLeft: "256px" })
    fireEvent.click(screen.getByRole("button", { name: "Auto-hide sidebar" }))
    expect(sidebar).toHaveAttribute("inert")
    expect(topBar).toHaveStyle({ paddingLeft: "0px" })
  })

  it("hides the hover preview after clicking a navigation item without pinning it", () => {
    const view = render(workspace())
    const sidebar = document.getElementById("workspace-sidebar")!
    movePointer(2)
    movePointer(32)
    fireEvent.click(screen.getByRole("link", { name: /layout\.sidebar\.workflows/ }))
    expect(sidebar).toHaveAttribute("inert")

    jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams("mode=workflow") as ReturnType<typeof useSearchParams>)
    view.rerender(workspace())
    expect(sidebar).toHaveAttribute("inert")
    expect(localStorage.getItem(WORKSPACE_SIDEBAR_MODE_KEY)).toBe("hidden")
    movePointer(2)
    expect(sidebar).not.toHaveAttribute("inert")
  })

  it("dismisses the preview on a route change and waits for the pointer to re-enter the edge", () => {
    const view = render(workspace())
    const sidebar = document.getElementById("workspace-sidebar")!
    movePointer(2)
    jest.mocked(usePathname).mockReturnValue("/notifications")
    view.rerender(workspace())
    expect(sidebar).toHaveAttribute("inert")
    movePointer(3)
    expect(sidebar).toHaveAttribute("inert")
    movePointer(22)
    movePointer(2)
    expect(sidebar).not.toHaveAttribute("inert")
  })

  it("restores a pinned preference and lets the top-bar control pin without hover", () => {
    const view = render(workspace())
    fireEvent.click(screen.getByRole("button", { name: "Pin compact sidebar" }))
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }))
    expect(localStorage.getItem(WORKSPACE_SIDEBAR_MODE_KEY)).toBe("expanded")
    view.unmount()
    render(workspace())
    expect(document.getElementById("workspace-sidebar")).toHaveAttribute("data-sidebar-mode", "expanded")
  })

  it('hands the prepaint inset to the hydrated topbar and content without mounting a hidden-mode sidebar first', () => {
    localStorage.setItem(WORKSPACE_SIDEBAR_MODE_KEY, 'expanded')
    const container = document.createElement('div')
    container.innerHTML = renderToString(workspace())
    document.body.appendChild(container)
    const topbar = container.querySelector<HTMLElement>('[data-topbar]')!
    const body = container.querySelector('main')!.parentElement!
    // jsdom's CSSOM does not parse CSS variables in padding. Assert the SSR attribute.
    expect(topbar.getAttribute('style')).toContain('padding-left:var(--workspace-sidebar-inset, 0px)')
    expect(body.getAttribute('style')).toContain('padding-left:var(--workspace-sidebar-inset, 0px)')
    expect(container.querySelector('.workspace-frame-rail')).not.toBeNull()
    expect(container.querySelector('#workspace-sidebar')).toBeNull()
    render(workspace(), { container, hydrate: true })
    expect(container.querySelector('[data-topbar]')).toBe(topbar)
    expect(container.querySelector('main')?.parentElement).toBe(body)
    expect(topbar.style.paddingLeft).toBe('256px')
    expect(body.style.paddingLeft).toBe(topbar.style.paddingLeft)
    expect(document.documentElement.style.getPropertyValue('--workspace-pinned-width')).toBe('256px')
    expect(container.querySelector('.workspace-frame-rail')).toBeNull()
    expect(container.querySelector('#workspace-sidebar')).toHaveAttribute('data-sidebar-mode', 'expanded')
  })
})