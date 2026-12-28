/** @jest-environment node */
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import InventoryPage from "@/app/inventory/page"
import { useIsMobile } from "@/app/hooks/use-mobile-view"
import type { SearchInputProps } from "@/app/components/ui/search-input"

let mockExpanded = false
jest.mock("@/app/components/ui/search-input", () => {
  const { SearchInput } = jest.requireActual<typeof import("@/app/components/ui/search-input")>("@/app/components/ui/search-input")
  return { SearchInput: (props: SearchInputProps) => <SearchInput {...props} alwaysExpanded={mockExpanded || props.alwaysExpanded} /> }
})
jest.mock("@/app/hooks/use-mobile-view", () => ({ useIsMobile: jest.fn() }))
jest.mock("@/app/context/LayoutContext", () => ({ useLayout: () => null }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: null }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/app/workspace-preview/preview-handoff", () => ({ usePreviewHandoff: jest.fn() }))
jest.mock("@/app/inventory/actions", () => ({}))
jest.mock("@/app/inventory/components/InventoryLevelsTab", () => ({ InventoryLevelsTab: () => null }))
jest.mock("@/app/context/ScreenAccessContext", () => ({ useOptionalScreenAccess: () => ({ canAccessNavKey: () => true }) }))
jest.mock("@/app/inventory/components/CreateInventoryStockDialog", () => ({ CreateInventoryStockDialog: () => null }))
jest.mock("@/app/components/printer/PrinterSyncBadge", () => ({ PrinterSyncBadge: () => null }))

it("links to Company instead of duplicating settings and keeps the stock filters together", async () => {
  jest.mocked(useIsMobile).mockReturnValue(false)
  const desktop = renderToStaticMarkup(<InventoryPage />)
  mockExpanded = true
  const expanded = renderToStaticMarkup(<InventoryPage />)
  mockExpanded = false
  jest.mocked(useIsMobile).mockReturnValue(true)
  const mobile = renderToStaticMarkup(<InventoryPage />)
  const { css } = await postcss([tailwindcss({ ...config, content: [
    "./app/components/ui/list-toolbar.tsx",
    { raw: desktop + expanded + mobile, extension: "html" },
  ] })]).process(readFileSync("app/globals.css", "utf8"), { from: undefined })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    for (const width of [1280, 768, 390]) {
      await page.setViewportSize({ width, height: 600 })
      await page.setContent(`<!doctype html><style>${css}</style>${width < 768 ? mobile : desktop}`)
      const header = page.locator("[data-toolbar-font]")
      const action = header.getByRole("link", { name: /settings.nav.officeLocations/ })
      expect(await action.getAttribute("href")).toBe("/settings?tab=company#office-locations")
      expect(await header.getByRole("tab").count()).toBe(0)
      expect(await action.isVisible()).toBe(true)
      expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      if (width < 768) {
        expect(await header.getByRole("button", { name: "common.search" }).isVisible()).toBe(true)
        expect(await header.locator("[data-list-toolbar]").count()).toBe(0)
        continue
      }
      const box = await action.boundingBox()
      expect(box!.x + box!.width / 2).toBeCloseTo(width / 2, 0)
      const view = header.locator("[data-toolbar-controls]")
      const search = await view.getByRole("button", { name: "pos.searchCatalog" }).boundingBox()
      const sort = await view.locator('[data-inline-selector="sort"]').boundingBox()
      const location = await view.getByRole("combobox", { name: "common.location" }).boundingBox()
      expect(sort!.x - search!.x - search!.width).toBeCloseTo(8, 0)
      expect(location!.x - sort!.x - sort!.width).toBeCloseTo(8, 0)
      expect(width - location!.x - location!.width).toBe(width >= 1024 ? 32 : 16)

      await page.setContent(`<!doctype html><style>${css}</style>${expanded}`)
      const field = await view.getByRole("textbox").boundingBox()
      expect(field!.width).toBeGreaterThan(150)
      expect(field!.x + field!.width).toBeCloseTo(sort!.x - 8, 0)
      expect(await action.boundingBox()).toEqual(box)
      expect(await view.getByRole("combobox").boundingBox()).toEqual(location)
    }
  } finally { await browser.close() }
})