/** @jest-environment node */
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import { TopBar } from "@/app/components/navigation/TopBar"
import { WorkspaceAssistantContext } from "@/app/components/screen-assistant/workspace-assistant-context"
import { RecordBreadcrumbActions } from "@/app/records/[id]/components/RecordBreadcrumbActions"

const category = { id: "ideas", name: "Ideas and long-running product experiments" }
jest.mock("next/navigation", () => ({ usePathname: () => "/records/current", useSearchParams: () => new URLSearchParams("category=ideas&recordView=view") }))
jest.mock("next/dynamic", () => () => () => null)
jest.mock("@/app/hooks/use-breadcrumb-history", () => ({ useNavigationHistory: () => ({ items: [], hasHistory: false }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key === "common.openMenu" ? "Open menu" : "" }) }))
jest.mock("@/app/context/SiteContext", () => ({ useOptionalSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/components/navigation/PosTopBarActions", () => ({ PosTopBarActions: () => null }))
jest.mock("@/app/components/navigation/PosTopBarSync", () => ({ PosTopBarSync: () => null }))
jest.mock("@/app/workspace-preview/WorkspaceStartupBoundary", () => ({ useWorkspaceStartup: () => null }))
jest.mock("@/app/records/lib/record-navigation", () => ({ getRecordNeighbors: () => ({ previous: "/records/prev", next: "/records/next" }) }))
// Serialize the page-owned portal contents; the browser places them in the real shell slots.
jest.mock("@/app/components/navigation/topbar-primary-actions", () => ({
  TopBarActionPortal: ({ slotId, children }: { slotId: string; children: React.ReactNode }) => <template data-slot={slotId}>{children}</template>,
}))

const noop = () => {}
const markup = renderToStaticMarkup(<>
  <WorkspaceAssistantContext.Provider value={{ openGeneral: noop, closeGeneral: noop }}>
    <TopBar title="Current record title" isCollapsed isMobile onMobileSidebarOpen={noop} onCollapse={noop} />
  </WorkspaceAssistantContext.Provider>
  <RecordBreadcrumbActions recordId="current" siteId="site" category={category} isSaving={false} />
</>)
let css: string
beforeAll(async () => {
  const source = (file: string) => readFileSync(`app/${file}.css`, "utf8")
  const globals = await postcss([tailwindcss({ ...config, content: [{ raw: markup, extension: "html" }] })])
    .process(source("globals"), { from: undefined })
  css = globals.css + source("safari-fix") + source("styles/mobile-primary-buttons")
})

it.each([chromium, webkit].map(engine => [engine.name(), engine] as const))("fits both crumbs and the record controls on a narrow or wide %s viewport", async (name, engine) => {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 700 }, offline: true })
    page.setDefaultTimeout(2000)
    await page.setContent(`<!doctype html><html class="${name === "webkit" ? "safari" : ""}"><style>${css}</style><body>${markup}</body></html>`)
    await page.locator("template[data-slot]").evaluateAll(nodes => nodes.forEach(node => {
      const template = node as HTMLTemplateElement
      document.getElementById(template.dataset.slot!)!.append(template.content)
    }))
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({ width, height: 700 })
      const targets = [
        page.getByRole("link", { name: "Records", exact: true }), page.getByRole("link", { name: category.name }),
        page.getByRole("link", { name: "Previous record" }), page.getByRole("link", { name: "Next record" }),
        page.getByRole("button", { name: "Help" }),
        page.getByRole("button", { name: width < 768 ? "Open menu" : "Expand sidebar" }),
      ]
      for (const target of targets) {
        // Must be visible, on-screen and not covered by adjacent controls.
        expect(await target.evaluate(el => {
          const r = el.getBoundingClientRect()
          return r.width >= 24 && r.left >= 0 && r.right <= innerWidth && r.bottom <= 64 &&
            el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        })).toBe(true)
      }
      expect(await page.getByText("Current record title").count()).toBe(0)
    }
  } finally { await browser.close() }
}, 30_000)