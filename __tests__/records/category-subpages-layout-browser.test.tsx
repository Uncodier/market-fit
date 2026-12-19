/** @jest-environment node */
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import tailwindConfig from "@/tailwind.config"
import { RecordCategoryDocumentHeader } from "@/app/records/components/RecordCategoryDocumentHeader"
import { CategoryHeaderChrome } from "@/app/records/components/CategoryHeaderChrome"
import type { RecordCategory } from "@/app/records/actions"
import messages from "@/app/context/locales/screens/operations-en.json"
import { recordAccessMessages } from "@/app/context/locales/screens/record-access"

jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ locale: "en", t: (key: keyof typeof messages) => messages[key] || recordAccessMessages("en")[key] || key }) }))
jest.mock("@/app/context/SiteContext", () => ({ useOptionalSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/WorkspaceAccessSnapshot", () => ({ useWorkspaceAccessSnapshot: () => ({ actor: "manager", siteId: "site", read: { status: "ready", role: "owner", locationRestricted: false, blockedScreens: [] } }) }))
jest.mock("@/app/records/category-presentation-actions", () => ({ getRecordCategoryComments: jest.fn(), addRecordCategoryComment: jest.fn() }))

const category = { id: "root", site_id: "site", system_key: null, deleted_at: null, name: `Offers in progress\n${"Documentation".repeat(10)}`,
  description: null, icon: null, cover_preset: null, created_at: "2026-12-01", updated_at: "2026-12-01", template_fields: [] } satisfies RecordCategory & { system_key: null; deleted_at: null }
const child = { ...category, id: "child", parent_category_id: "root", name: "Implementation details", icon: "📄" }
const markup = renderToStaticMarkup(<RecordCategoryDocumentHeader category={category} categories={[category, child]}
  tools={<CategoryHeaderChrome category={category} canEdit onSave={jest.fn()} />}
  query="category=root&property=obsolete&client=demo-test" onOpen={() => {}} />)
const covered = { ...category, cover_preset: "mist" as const, icon: "📄" }
const withCover = renderToStaticMarkup(<RecordCategoryDocumentHeader category={covered} categories={[covered]}
  tools={<CategoryHeaderChrome category={covered} canEdit onSave={jest.fn()} />} query="" onOpen={() => {}} />)
const css = postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup + withCover, extension: "html" }] })])
  .process("@tailwind base; @tailwind utilities;", { from: undefined })

it.each([{ engine: webkit, name: "WebKit", width: 390 }, { engine: chromium, name: "Chromium", width: 1100 }])(
  "wraps the full document title and shows the subpage link without horizontal overflow in $name", async ({ engine, width }) => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ offline: true, viewport: { width, height: 800 } })
      await page.setContent(markup)
      await page.addStyleTag({ content: (await css).css })
      const title = page.getByRole("heading", { level: 1 })
      const metrics = await title.evaluate(el => ({ height: el.getBoundingClientRect().height, line: parseFloat(getComputedStyle(el).lineHeight),
        font: parseFloat(getComputedStyle(el).fontSize), whitespace: getComputedStyle(el).whiteSpace,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }))
      expect(await title.textContent()).toBe(category.name)
      expect(metrics.whitespace).toBe("pre-wrap")
      expect(metrics.height).toBeGreaterThan(metrics.line * 2)
      expect(metrics.font).toBeGreaterThanOrEqual(width < 768 ? 32 : 40)
      expect(metrics.overflow).toBe(0)
      const titleY = (await title.boundingBox())!.y
      for (const name of ["Add icon", "Add cover", "Add comment", "Share category"]) {
        const action = (await page.getByRole("button", { name }).boundingBox())!
        expect(action.y + action.height).toBeLessThanOrEqual(titleY)
        expect(action.x).toBeGreaterThanOrEqual(0)
        expect(action.x + action.width).toBeLessThanOrEqual(width)
      }
      const link = page.getByRole("link", { name: "Implementation details" })
      expect(await link.getAttribute("href")).toBe("/records?category=child&client=demo-test")
      expect((await link.boundingBox())!.y).toBeGreaterThan((await title.boundingBox())!.y + metrics.height)
      await page.setContent(`<main style="margin-left:40px">${withCover}</main>`)
      await page.addStyleTag({ content: (await css).css })
      const banner = (await page.getByRole("img").first().boundingBox())!
      expect(banner.x).toBeCloseTo(40, 0)
      expect(banner.width).toBeCloseTo(width - 40, 0)
      const icon = (await page.getByRole("button", { name: /Change icon/ }).boundingBox())!
      expect(icon.y).toBeLessThan(banner.y + banner.height)
      expect(icon.y + icon.height).toBeGreaterThan(banner.y + banner.height)
    } finally { await browser.close() }
  }, 20_000,
)