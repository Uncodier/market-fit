/** @jest-environment node */
import { existsSync, readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, type Browser } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import { TrendsColumn } from "@/app/components/trends/TrendsColumn"
import { ContentBoardColumns } from "@/app/content/components/ContentBoardColumns"
import { ContentKanban } from "@/app/content/components/ContentKanban"
import { ContentSkeleton } from "@/app/content/components/ContentSkeleton"
import type { ContentItem } from "@/app/content/actions"

jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/app/content/actions", () => ({ updateContent: jest.fn() }))

const items: ContentItem[] = Array.from({ length: 4 }, (_, index) => ({
  id: `item-${index}`, title: `Article ${index}`, description: null, type: index % 2 ? "video" : "blog_post",
  status: "draft", segment_id: null, campaign_id: null, performance_rating: null, site_id: "site", author_id: null,
  user_id: null, instructions: null, text: null, content: null, tags: null, created_at: "2026-12-23",
  updated_at: "2026-12-23", published_at: null, word_count: null, estimated_reading_time: null, seo_score: null,
}))

const suite = existsSync(chromium.executablePath()) ? describe : describe.skip
suite("Content Kanban column alignment", () => {
  let browser: Browser
  let css: string

  beforeAll(async () => {
    const content = ["app/content/components/ContentBoardColumns.tsx", "app/content/components/ContentKanban.tsx",
      "app/content/components/ContentSkeleton.tsx", "app/components/trends/TrendsColumn.tsx",
      "app/components/ui/collection-grouping-board.tsx", "app/components/ui/button.tsx", "app/components/ui/badge.tsx",
      "app/components/ui/toolbar-icon-button.tsx", "app/components/ui/select.tsx"].map(path => ({
      raw: readFileSync(path, "utf8"), extension: "tsx",
    }))
    css = (await postcss([tailwindcss({ ...config, content })]).process(
      readFileSync("app/globals.css", "utf8"), { from: undefined },
    )).css
    browser = await chromium.launch()
  }, 15_000)

  afterAll(async () => { await browser?.close() })

  it.each([
    { width: 390, loading: false, canGroup: true },
    { width: 1440, loading: false, canGroup: true },
    { width: 1440, loading: false, canGroup: false },
    { width: 1440, loading: true, canGroup: false },
  ])("aligns headers and bodies at $width px (loading=$loading, group selector=$canGroup)", async ({ width, loading, canGroup }) => {
    const page = await browser.newPage({ viewport: { width, height: 850 } })
    try {
      const trends = <TrendsColumn />
      const markup = renderToStaticMarkup(loading
        ? <ContentBoardColumns trends={trends}><ContentSkeleton /></ContentBoardColumns>
        : <ContentKanban trends={trends} contentItems={canGroup ? items : items.slice(0, 1)} segments={[]} campaigns={[]}
            onContentClick={jest.fn()} onUpdateContentStatus={jest.fn()} />)
      await page.setContent(`<!doctype html><style>${css}main{overflow-x:auto}</style><main>${markup}</main>`)
      const statusHeaders = loading ? page.locator('[data-status] > :first-child') : page.getByRole("heading", { name: /^content\.status\./ }).locator("../..")
      const trendsHeader = page.getByRole("heading", { name: "Trends" }).locator("../..")
      const headerBoxes = await statusHeaders.evaluateAll(headers => headers.map(header => {
        const { top, bottom } = header.getBoundingClientRect()
        return { top, bottom }
      }))
      const { y, height } = (await trendsHeader.boundingBox())!
      expect(headerBoxes).toEqual(Array.from({ length: 5 }, () => ({ top: y, bottom: y + height })))

      const selector = page.getByRole("combobox", { name: "collectionGrouping.label" })
      expect(await selector.count()).toBe(canGroup ? 1 : 0)
      if (canGroup) {
        const box = (await selector.boundingBox())!
        expect(box.y + box.height).toBeLessThanOrEqual(y)
        expect(box.x + box.width).toBeLessThanOrEqual(width)
      }
      if (width === 390) {
        await statusHeaders.last().scrollIntoViewIfNeeded()
        expect(await page.locator("main").evaluate(main => main.scrollLeft)).toBeGreaterThan(0)
      }
    } finally { await page.close() }
  }, 15_000)
})