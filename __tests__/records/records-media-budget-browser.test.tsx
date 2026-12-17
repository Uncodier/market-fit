/** @jest-environment node */
import { renderToStaticMarkup } from "react-dom/server"
import { chromium } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import tailwindConfig from "@/tailwind.config"
import { RecordTableCellValue } from "@/app/records/components/RecordTableCellValue"

it("overlaps the leading avatars within the column and defers far-away image requests", async () => {
  const notes = [1, 2, 3, 4, 4].map(i => `![](/images/${i}.svg)`).join(" ") + " Evidence"
  const markup = renderToStaticMarkup(<main className="w-44">
    <div id="near"><RecordTableCellValue type="description" text={notes} /></div>
    <div style={{ height: 24_000 }} />
    <div id="far"><RecordTableCellValue type="file" text="/images/far.svg" /></div>
  </main>)
  const { css } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup, extension: "html" }] })])
    .process("@tailwind base; @tailwind utilities;", { from: undefined })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 480 } })
    page.setDefaultTimeout(5_000)
    const origin = "https://records.example.test"
    const requests: string[] = []
    await page.route("**/*", async route => {
      const { pathname } = new URL(route.request().url())
      if (pathname === "/") return route.fulfill({ contentType: "text/html", body: `<style>${css}</style>${markup}` })
      requests.push(pathname)
      return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" />' })
    })
    await page.goto(origin)
    await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLImageElement>("#near img")).every(img => img.naturalWidth > 0))
    expect(requests.sort()).toEqual(["/images/1.svg", "/images/2.svg", "/images/3.svg"])
    const avatars = await page.locator("#near img").evaluateAll(imgs => imgs.map(img => {
      const { x, width, height } = img.getBoundingClientRect()
      return { x, width, height }
    }))
    expect(avatars).toHaveLength(3)
    expect(avatars[0]).toMatchObject({ width: 24, height: 24 })
    expect(avatars[1].x).toBeGreaterThan(avatars[0].x)
    expect(avatars[1].x).toBeLessThan(avatars[0].x + avatars[0].width)
    const label = (await page.getByText("Evidence", { exact: true }).boundingBox())!
    expect(label.x).toBeGreaterThan(avatars[2].x + avatars[2].width)
    expect(await page.locator("#near").evaluate(el => el.scrollWidth === el.clientWidth)).toBe(true)
    await page.locator("#far").scrollIntoViewIfNeeded()
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>("#far img")!.naturalWidth > 0)
    expect(requests).toHaveLength(4)
    expect(requests).toContain("/images/far.svg")
  } finally {
    await browser.close()
  }
}, 30_000)