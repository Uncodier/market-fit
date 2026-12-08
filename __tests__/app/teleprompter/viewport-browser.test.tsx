/** @jest-environment node */
import { renderToStaticMarkup } from "react-dom/server"
import { chromium } from "playwright"
import { ScriptViewport } from "@/app/teleprompter/ScriptViewport"

it("places the last word on the reading line at the scroll endpoint across font sizes and viewport widths", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    for (const [width, fontSize, lineHeight, padding] of [[390, 72, 2, 40], [1280, 16, 1.5, 20]]) {
      await page.setViewportSize({ width, height: 700 })
      const script = renderToStaticMarkup(<ScriptViewport scrollContainerRef={null} settings={{
        fontSize, lineHeight, padding, scrollSpeed: 50, backgroundColor: '#000', textColor: '#fff',
      }} text={'First long paragraph. '.repeat(80) + '\nLast'} />)
      await page.setContent(`<!doctype html><style>html,body{margin:0;height:100%}</style>${script}`)
      const gap = await page.getByRole('region', { name: 'Script' }).evaluate(viewport => {
        viewport.scrollTop = viewport.scrollHeight
        const node = viewport.firstElementChild!.firstChild!
        const range = document.createRange()
        range.setStart(node, node.textContent!.length - 4)
        range.setEnd(node, node.textContent!.length)
        const lastWord = range.getBoundingClientRect()
        return Math.abs(lastWord.top + lastWord.height / 2 - innerHeight / 2)
      })
      // Font ink and the CSS line box have slightly different optical centers.
      expect(gap).toBeLessThan(fontSize * 0.1 + 1)
    }
  } finally {
    await browser.close()
  }
})