/** @jest-environment node */

import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import tailwindConfig from "@/tailwind.config"
import { RecordsTable } from "@/app/records/components/RecordsTable"
import { RecordsSidebar } from "@/app/records/components/RecordsSidebar"
import { recordsTableBodyClassName, recordsTableInsetClassName, recordsTableUnderlayClassName, recordsTableViewportClassName } from "@/app/records/components/records-table-layout"
import type { RecordItem } from "@/app/records/actions"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key === "addRow" ? "Add Row" : "" }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/records/actions", () => ({ resolveRelationsForSidebar: jest.fn() }))

const records: RecordItem[] = Array.from({ length: 25 }, (_, index) => ({
  id: `record-${index}`, site_id: "site", category_id: "collection", title: `Record ${index}`,
  description: null, status: "draft", data: {}, relations: {},
  created_at: "2026-06-12T12:00:00Z", updated_at: "2026-06-12T12:00:00Z",
}))

function Fixture() {
  return <>
    <div className="h-16">Top bar</div>
    <div className={`flex ${recordsTableViewportClassName}`}>
      <aside className="fixed top-16 z-[100] hidden h-[calc(100dvh-4rem)] w-[319px] md:block">
        <RecordsSidebar categories={[]} records={records} selectedCategory="all" selectedRelation={null}
          onSelectCategory={jest.fn()} isCollapsed={false} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col md:ml-[319px]">
        <header className="h-16 shrink-0">Records toolbar</header>
        <div role="region" aria-label="Records" tabIndex={0}
          className={`flex min-w-0 flex-1 flex-col ${recordsTableBodyClassName} ${recordsTableUnderlayClassName}`}>
          <div className={`flex flex-1 flex-col ${recordsTableInsetClassName}`}>
            <div className="p-4 md:p-8">
              <RecordsTable records={records} categories={[]} currentPage={1} itemsPerPage={25} totalRecords={50}
                onPageChange={jest.fn()} onItemsPerPageChange={jest.fn()} selectedRecords={new Set()}
                onToggleRecordSelection={jest.fn()} onRecordClick={jest.fn()} onSaveProperty={jest.fn()}
                onAddProperty={jest.fn()} onManageProperties={jest.fn()} onViewCategory={jest.fn()} onAddRow={jest.fn()} />
            </div>
          </div>
        </div>
      </div>
    </div>
  </>
}

const markup = renderToStaticMarkup(<Fixture />)
const compiled = postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup, extension: "html" }] })])
  .process("@tailwind base; @tailwind utilities;", { from: undefined })

it("offers a tappable 44px Add Row target at the bottom of the table on touch screens", async () => {
  const { css } = await compiled
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ offline: true, hasTouch: true, viewport: { width: 390, height: 520 } })
    await page.setContent(markup)
    await page.addStyleTag({ content: css })
    const body = page.getByRole("region", { name: "Records" })
    await body.evaluate(element => element.scrollTo(0, element.scrollHeight))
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
    await page.setContent(markup)
    await page.addStyleTag({ content: `:root { --background: 0 0% 100%; } ${css}` })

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

    // The pointer is in the panel's padding, outside the table.
    await page.mouse.move(sidebarRight + 4, bodyBox.y + 4)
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