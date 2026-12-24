/** @jest-environment node */

import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import tailwindConfig from "@/tailwind.config"
import { RecordsTable } from "@/app/records/components/RecordsTable"
import { RecordsSidebar } from "@/app/records/components/RecordsSidebar"
import { RecordsCollectionPane } from "@/app/records/components/RecordsCollectionPane"
import { RecordsPageHeader } from "@/app/records/components/RecordsPageHeader"
import { recordsTableViewportClassName } from "@/app/records/components/records-table-layout"
import type { RecordItem } from "@/app/records/actions"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key === "addRow" ? "Add Row" : "" }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/records/actions", () => ({ resolveRelationsForSidebar: jest.fn() }))
jest.mock("@/app/context/LayoutContext", () => ({ useLayout: () => ({ sidebarWidth: 0 }) }))

const records: RecordItem[] = Array.from({ length: 25 }, (_, index) => ({
  id: `record-${index}`, site_id: "site", category_id: "collection", title: `Record ${index}`,
  description: null, status: "draft", data: {}, relations: {},
  created_at: "2026-06-12T12:00:00Z", updated_at: "2026-06-12T12:00:00Z",
}))

function Fixture({ artifact = false }: { artifact?: boolean }) {
  return <>
    {!artifact && <><div data-topbar className="fixed inset-x-0 top-0 z-[200] h-[var(--topbar-height)] bg-background/80 backdrop-blur">Top bar</div>
      <div aria-hidden="true" className="h-[var(--topbar-height)]" /></>}
    <div className={`workspace-collection flex ${recordsTableViewportClassName}`}>
      {!artifact && <aside className="fixed top-[var(--topbar-height)] z-[100] hidden h-[calc(100dvh-var(--topbar-height))] w-[319px] md:block">
        <RecordsSidebar categories={[]} records={records} selectedCategory="all" selectedRelation={null}
          onSelectCategory={jest.fn()} isCollapsed={false} />
      </aside>}
      <RecordsCollectionPane table sidebarOpen={!artifact} artifact={artifact} label="Records" scrollRef={null} toolbar={
        <RecordsPageHeader isMobile={false} isSidebarCollapsed={false} toggleSidebar={jest.fn()}>
          <button type="button">Records toolbar</button>
        </RecordsPageHeader>}>
        <h1>Collection title</h1>
        <div className="p-4 md:p-8">
          <RecordsTable records={records} categories={[]} currentPage={1} itemsPerPage={25} totalRecords={50}
            onPageChange={jest.fn()} onItemsPerPageChange={jest.fn()} selectedRecords={new Set()}
            onToggleRecordSelection={jest.fn()} onRecordClick={jest.fn()} onSaveProperty={jest.fn()}
            onAddProperty={jest.fn()} onManageProperties={jest.fn()} onViewCategory={jest.fn()} onAddRow={jest.fn()} />
        </div>
      </RecordsCollectionPane>
    </div>
  </>
}

const markup = renderToStaticMarkup(<Fixture />)
const compiled = postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup, extension: "html" }] })])
  .process("@tailwind base; @tailwind components; @tailwind utilities; @layer components { .workspace-collection { padding-bottom: var(--workspace-dock-space, 0px); } }", { from: undefined })

it("offers a tappable 44px Add Row target at the bottom of the table on touch screens", async () => {
  const { css } = await compiled
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ offline: true, hasTouch: true, viewport: { width: 390, height: 520 } })
    await page.setContent(`<!doctype html><style>:root { --workspace-header-height: 64px; --topbar-height: 64px; --workspace-dock-space: 78px; } ${css}</style>${markup}`)
    const body = page.getByRole("region", { name: "Records" })
    const region = (await body.boundingBox())!
    expect(region.y + region.height).toBeCloseTo(520, 1)
    await body.evaluate(element => element.scrollTo(0, element.scrollHeight))
    const footer = (await page.getByText("50", { exact: true }).boundingBox())!
    expect(footer.y + footer.height).toBeLessThanOrEqual(520 - 78)
    const button = page.getByRole("button", { name: "Add Row" })
    const box = (await button.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    await button.tap({ trial: true })
  } finally {
    await browser.close()
  }
}, 30_000)

it.each([
  { name: "Chromium", engine: chromium, width: 960 },
  { name: "WebKit", engine: webkit, width: 960 },
  { name: "WebKit", engine: webkit, width: 390 },
])("scrolls the panel, not the table or the page, in $name at $width px", async ({ engine, width }) => {
  const { css } = await compiled
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ offline: true, viewport: { width, height: 520 } })
    await page.setContent(`<!doctype html><style>:root { --background: 0 0% 100%; --workspace-header-height: 64px; --topbar-height: ${width < 768 ? 64 : 105}px; } ${css}</style>${markup}`)

    const body = page.getByRole("region", { name: "Records" })
    const toolbar = page.getByText("Records toolbar")
    const sidebar = page.getByRole("complementary", { includeHidden: true })
    const title = page.getByRole("columnheader", { name: "Title" })
    const footer = page.getByText("50", { exact: true })
    const bodyBox = (await body.boundingBox())!
    const toolbarBox = await toolbar.boundingBox()
    const sidebarBox = await sidebar.boundingBox()
    const titleBox = (await title.boundingBox())!
    const footerBox = (await footer.boundingBox())!
    const sidebarRight = sidebarBox ? sidebarBox.x + sidebarBox.width : bodyBox.x
    expect(titleBox.x).toBeGreaterThan(sidebarRight)

    // The scrollport reaches y=0, but its first item starts BELOW both bars.
    const top = (await page.locator("[data-topbar]").boundingBox())!
    const bar = page.locator("[data-toolbar-font]")
    const sticky = (await bar.boundingBox())!
    const heading = page.getByRole("heading", { name: "Collection title" })
    const initial = (await heading.boundingBox())!
    expect(bodyBox.y).toBe(0)
    expect(sticky.y).toBe(top.height)
    expect(initial.y).toBeCloseTo(sticky.y + sticky.height)
    for (const [selector, targetY] of [["[data-toolbar-font]", sticky.y + sticky.height / 2], ["[data-topbar]", top.height / 2]] as const) {
      await body.evaluate((el, delta) => { el.scrollTop = delta }, initial.y + initial.height / 2 - targetY)
      // Browser hit testing: heading actually painted behind the translucent
      // surface (not just a rect offscreen); the bar receives input first.
      expect(await heading.evaluate((el, { x, y, selector }) => {
        const stack = document.elementsFromPoint(x, y)
        return stack.includes(el) && !!stack[0].closest(selector)
      }, { x: sidebarRight + 80, y: targetY, selector })).toBe(true)
      expect(await bar.boundingBox()).toEqual(sticky)
      expect(await page.locator("[data-topbar]").boundingBox()).toEqual(top)
    }
    await body.evaluate(el => { el.scrollTop = 0 })
    expect(await heading.boundingBox()).toEqual(initial)

    // The pointer is in the panel's padding, outside the table.
    await page.mouse.move(sidebarRight + 4, initial.y + 4)
    await page.mouse.wheel(180, 0)
    await page.waitForFunction(() => document.querySelector('[aria-label="Records"]')!.scrollLeft > 0)
    expect((await title.boundingBox())!.x).toBeLessThan(titleBox.x)
    expect((await footer.boundingBox())!.x).toBeLessThan(footerBox.x)
    if (sidebarBox) {
      const surface = await sidebar.locator(":scope > div").evaluate(el => {
        const style = getComputedStyle(el)
        return { blur: style.backdropFilter, background: style.backgroundColor }
      })
      expect(surface).toEqual({ blur: "blur(12px)", background: "rgba(255, 255, 255, 0.7)" })
      const shiftedTitle = (await title.boundingBox())!
      expect(shiftedTitle.x).toBeLessThan(sidebarRight)
      expect(shiftedTitle.x + shiftedTitle.width).toBeGreaterThan(sidebarRight)
    }

    await body.evaluate(element => element.scrollTo(element.scrollWidth, element.scrollHeight))
    const lastColumn = (await page.getByRole("columnheader", { name: "Created At" }).boundingBox())!
    expect(lastColumn.x).toBeGreaterThanOrEqual(bodyBox.x)
    expect(lastColumn.x + lastColumn.width).toBeLessThanOrEqual(bodyBox.x + bodyBox.width)
    expect((await footer.boundingBox())!.y).toBeLessThan(footerBox.y)
    expect(await toolbar.boundingBox()).toEqual(toolbarBox)
    expect(await sidebar.boundingBox()).toEqual(sidebarBox)
    expect(await page.evaluate(() => ({ x: scrollX, y: scrollY, width: document.documentElement.scrollWidth })))
      .toEqual({ x: 0, y: 0, width })
  } finally {
    await browser.close()
  }
}, 30_000)

it("reserves no space for hidden bars in an embedded artifact", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 520 } })
    await page.setContent(renderToStaticMarkup(<Fixture artifact />))
    await page.addStyleTag({ content: `:root { --topbar-height: 0px; --workspace-header-height: 64px; } ${(await compiled).css}` })
    expect(await page.locator("[data-topbar], [data-toolbar-font]").count()).toBe(0)
    expect((await page.getByRole("heading", { name: "Collection title" }).boundingBox())!.y).toBe(0)
  } finally { await browser.close() }
})