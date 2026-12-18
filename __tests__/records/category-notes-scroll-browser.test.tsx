/** @jest-environment node */
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import tailwindConfig from "@/tailwind.config"
import type { RecordCategory } from "@/app/records/actions"
import type { CategoryMarkdownEditor } from "@/app/records/hooks/useCategoryMarkdownEditor"
import { RecordCategoryDocumentHeader } from "@/app/records/components/RecordCategoryDocumentHeader"
import { CategoryMarkdown } from "@/app/records/components/CategoryMarkdown"
import { recordsTableBodyClassName, recordsTableContentClassName, recordsTableViewportClassName } from "@/app/records/components/records-table-layout"

jest.mock("react-markdown", () => ({ __esModule: true, default: ({ children }: { children: string }) => <p>{children}</p> }))
jest.mock("remark-gfm", () => ({ __esModule: true, default: jest.fn() }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "Pages" }) }))

const root: RecordCategory = { id: "parent", site_id: "site", name: "My collection", template_fields: [],
  created_at: "2026-12-17", updated_at: "2026-12-17", icon: null, description: null }
const child = { ...root, id: "child", name: "Child page", parent_category_id: root.id }
const editor = { current: null, editor: null } as CategoryMarkdownEditor

it.each([
  { engine: webkit, name: "WebKit", width: 390, notes: "", hasRows: true, hasPages: true },
  { engine: chromium, name: "Chromium", width: 1100, notes: "Shared introduction", hasRows: true, hasPages: false },
  { engine: webkit, name: "WebKit", width: 1100, notes: "Shared introduction", hasRows: false, hasPages: true },
])("keeps notes visible below the title before pages ($hasPages) and records ($hasRows) in $name", async ({ engine, width, notes, hasRows, hasPages }) => {
  const category = { ...root, content_markdown: notes }
  const markup = renderToStaticMarkup(<main className={`flex flex-col ${recordsTableViewportClassName}`}>
    <div className="h-16 shrink-0">Records toolbar</div>
    <div data-records-scrollport className={`flex flex-1 flex-col ${recordsTableBodyClassName}`}>
      <div className={recordsTableContentClassName}>
        <RecordCategoryDocumentHeader category={category} categories={hasPages ? [root, child] : [root]} query="" onOpen={() => {}}
          notes={<CategoryMarkdown category={category} canEdit={!notes} editor={editor} />} />
        {hasRows && <table><tbody>{Array.from({ length: 60 }, (_, i) => <tr key={i}><td>Row {i + 1}</td></tr>)}</tbody></table>}
      </div>
    </div>
  </main>)
  const { css } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup, extension: "html" }] })])
    .process("@tailwind base; @tailwind utilities;", { from: undefined })
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ offline: true, viewport: { width, height: 700 } })
    await page.setContent(markup)
    await page.addStyleTag({ content: css })
    const pane = page.locator("[data-records-scrollport]")
    const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!
    const note = (await page.getByRole("region", { name: "Category notes" }).boundingBox())!
    expect(await pane.evaluate(el => el.scrollTop)).toBe(0)
    expect(note.y).toBeGreaterThanOrEqual(title.y + title.height)
    expect(note.y + note.height).toBeLessThan(700)
    let bottom = note.y + note.height
    if (hasPages) {
      const block = (await page.getByRole("navigation", { name: "Pages" }).boundingBox())!
      expect(block.y).toBeGreaterThanOrEqual(bottom)
      bottom = block.y + block.height
    }
    if (hasRows) {
      expect((await page.getByRole("table").boundingBox())!.y).toBeGreaterThanOrEqual(bottom)
      await pane.evaluate(el => { el.scrollTop = 80 })
      expect(await pane.evaluate(el => el.scrollTop)).toBe(80)
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
    }
  } finally { await browser.close() }
}, 20_000)