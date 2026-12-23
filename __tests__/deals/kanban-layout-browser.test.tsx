/** @jest-environment node */
import { existsSync, readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit, type Browser } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import { DealsKanban, DealsKanbanSkeleton } from "@/app/deals/components/DealsKanban"
import { CollectionGroupingBoard } from '@/app/components/ui/collection-grouping-board'
import type { Deal } from "@/app/deals/types"

jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => key }),
}))

const deal: Deal = {
  id: "1", name: "Short column deal", stage: "prospecting", amount: 100, currency: "USD",
  status: "open", company_id: null, company: null, site_id: "site", expected_close_date: null,
  notes: null, qualification_score: null, qualification_criteria: {}, sales_order_id: null,
  accepted_quotation_id: null, created_at: "2026-11-30", updated_at: "2026-11-30",
}
const deals: Deal[] = [deal, ...Array.from({ length: 12 }, (_, index): Deal => ({
  ...deal, id: `long-${index}`, name: `Long column deal ${index + 1}`, stage: "negotiation",
}))]

let css: string
beforeAll(async () => {
  const content = ["app/deals/components/DealsKanban.tsx", "app/deals/components/DealsKanbanSkeleton.tsx", "app/components/ui/card.tsx", "app/components/ui/collection-grouping-board.tsx"].map((path) => ({
    raw: readFileSync(path, "utf8"), extension: "tsx",
  }))
  css = (await postcss([tailwindcss({ ...config, content })]).process(
    readFileSync("app/globals.css", "utf8"), { from: undefined },
  )).css
})

describe.each([{ name: "Chromium", engine: chromium }, { name: "WebKit", engine: webkit }])("Deals Kanban layout ($name)", ({ engine }) => {
  const suite = existsSync(engine.executablePath()) ? describe : describe.skip
  suite("constrained workspace pane", () => {
    let browser: Browser
    beforeAll(async () => { browser = await engine.launch() })
    afterAll(async () => { await browser?.close() })

    it('scrolls alternative columns inside a narrow workspace without overflowing the page', async () => {
      const page = await browser.newPage({ viewport: { width: 320, height: 450 } })
      try {
        const groups = ['East', 'West', 'North'].map(label => ({ label, key: label, rows: [label] }))
        const markup = renderToStaticMarkup(<CollectionGroupingBoard groups={groups} getKey={row => row} renderCard={row => <button>{row}</button>} />)
        await page.setContent(`<!doctype html><style>${css}</style><main>${markup}</main>`)
        const board = page.locator('main > div')
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
        expect(await board.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
        const lastCard = page.getByRole('region', { name: 'North' }).getByRole('button')
        await lastCard.scrollIntoViewIfNeeded()
        expect(await board.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
        expect((await lastCard.boundingBox())!.x).toBeLessThan(320)
      } finally { await page.close() }
    })

    it.each([320, 800])("keeps content-sized columns on a single row at %i px", async (width) => {
      const page = await browser.newPage({ viewport: { width, height: 450 } })
      try {
        const markup = renderToStaticMarkup(<DealsKanban deals={deals} onDealClick={jest.fn()} onUpdateDealStage={jest.fn()} />)
        await page.setContent(`<!doctype html><style>${css}</style><main>${markup}</main>`)
        const short = page.locator('[data-rfd-droppable-id="prospecting"]')
        const long = page.locator('[data-rfd-droppable-id="negotiation"]')
        const board = page.locator("main > div")
        expect(await board.evaluate((element) => ({
          overflow: getComputedStyle(element).overflowX,
          scrollsHorizontally: element.scrollWidth > element.clientWidth,
          scrollsVertically: element.scrollHeight > element.clientHeight,
        }))).toEqual({ overflow: "auto", scrollsHorizontally: true, scrollsVertically: false })
        const columnTops = await board.locator(":scope > div > div").evaluateAll((columns) =>
          columns.map((column) => column.getBoundingClientRect().top),
        )
        expect(columnTops).toHaveLength(6)
        expect(new Set(columnTops).size).toBe(1)
        expect(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth)).toBe(true)
        expect((await short.boundingBox())!.height).toBeLessThan(400)
        expect((await long.boundingBox())!.height).toBeGreaterThan(400)
        expect(await long.evaluate((element) => ({ overflow: getComputedStyle(element).overflowY, clipped: element.scrollHeight > element.clientHeight })))
          .toEqual({ overflow: "visible", clipped: false })

        const lastCard = page.getByText("Long column deal 12", { exact: true })
        await lastCard.evaluate((element) => element.scrollIntoView({ block: "center", inline: "center" }))
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
        expect(await board.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
        const cardBox = (await lastCard.boundingBox())!
        expect(cardBox.x).toBeGreaterThanOrEqual(0)
        expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(width)
        expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(450)
      } finally { await page.close() }
    }, 15_000)

    it("does not stretch loading columns to the height of the tallest one", async () => {
      const page = await browser.newPage({ viewport: { width: 800, height: 450 } })
      try {
        await page.setContent(`<!doctype html><style>${css}</style><main>${renderToStaticMarkup(<DealsKanbanSkeleton />)}</main>`)
        const columns = await page.locator("main > div > div > div").evaluateAll((columns) =>
          columns.map((column) => ({ height: column.clientHeight, top: column.getBoundingClientRect().top })),
        )
        expect(columns).toHaveLength(6)
        expect(new Set(columns.map(({ top }) => top)).size).toBe(1)
        expect(columns[0].height).toBeGreaterThan(columns[5].height)
      } finally { await page.close() }
    })
  })
})