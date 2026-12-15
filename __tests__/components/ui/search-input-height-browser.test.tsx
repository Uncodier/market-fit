/** @jest-environment node */
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, type Browser } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import { ListToolbar } from "@/app/components/ui/list-toolbar"
import { SearchInput } from "@/app/components/ui/search-input"

describe("SearchInput field height", () => {
  let browser: Browser
  let css: string
  const markup = renderToStaticMarkup(<main>
    <SearchInput alwaysExpanded placeholder="Default" />
    {[false, true].map(expanded => <ListToolbar key={String(expanded)} search={
      <SearchInput alwaysExpanded={expanded} placeholder="Toolbar" className="h-10 md:h-9" containerClassName="w-64" />
    } />)}
    <div className="mobile-filters-drawer-content"><SearchInput alwaysExpanded placeholder="Filters" /></div>
  </main>)

  beforeAll(async () => {
    css = (await postcss([tailwindcss({ ...config, content: [{ raw: markup, extension: "html" }] })])
      .process(readFileSync("app/globals.css", "utf8"), { from: undefined })).css
    browser = await chromium.launch()
  })
  afterAll(async () => { await browser?.close() })

  it.each([390, 1024])("keeps the toolbar height unchanged and fields at 40px at %ipx", async width => {
    const page = await browser.newPage({ viewport: { width, height: 600 } })
    try {
      await page.setContent(`<!doctype html><style>${css}</style>${markup}`)
      const toolbarHeights = await page.locator("[data-list-toolbar]").evaluateAll(rows =>
        rows.map(row => row.getBoundingClientRect().height))
      expect(toolbarHeights).toEqual([40, 40])
      const inputs = await page.getByRole("textbox").all()
      expect(inputs).toHaveLength(3)
      for (const input of inputs) {
        const boxes = await input.evaluate(field => [field, field.parentElement!.parentElement!.parentElement!]
          .map(element => element.getBoundingClientRect().height))
        expect(boxes).toEqual([40, 40])
      }
    } finally {
      await page.close()
    }
  })
})