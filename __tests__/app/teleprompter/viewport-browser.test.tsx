/** @jest-environment node */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import ts from "typescript"
import { ScriptViewport } from "@/app/teleprompter/ScriptViewport"
import { speechWords } from "@/app/teleprompter/speech-matching"
import type * as SpeechViewport from "@/app/teleprompter/speech-viewport"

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

it.each([chromium, webkit])('follows and seeks the rendered line at narrow and wide widths in %s', async engine => {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage()
    const source = readFileSync(resolve(__dirname, '../../../app/teleprompter/speech-viewport.ts'), 'utf8')
    const geometry = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
    const script = 'One short phrase about reading at your own pace.\n'.repeat(24)
    const words = speechWords(script)
    for (const [width, fontSize] of [[360, 40], [1280, 24]]) {
      await page.setViewportSize({ width, height: 700 })
      const markup = renderToStaticMarkup(<ScriptViewport scrollContainerRef={null} settings={{
        fontSize, lineHeight: 1.6, padding: 30, scrollSpeed: 50, backgroundColor: '#000', textColor: '#fff',
      }} text={script} />)
      await page.setContent(`<!doctype html><style>html,body{margin:0;height:100%}</style>${markup}`)
      const outcome = await page.getByRole('region', { name: 'Script' }).evaluate((viewport: HTMLDivElement, { geometry, words }) => {
        const exports = {} as typeof SpeechViewport
        new Function('exports', geometry)(exports)
        const script = viewport.firstElementChild as HTMLElement
        const index = Math.floor(words.length / 2) + 3
        exports.centerScriptWord(viewport, script, words[index])
        const cursor = exports.scriptCursorAtViewport(viewport, script, words)
        const range = document.createRange()
        range.setStart(script.firstChild!, words[index].start)
        range.setEnd(script.firstChild!, words[index].end)
        const word = range.getBoundingClientRect()
        return { scrollTop: viewport.scrollTop, gap: Math.abs(word.top + word.height / 2 - innerHeight / 2), cursor, index }
      }, { geometry, words })
      expect(outcome.scrollTop).toBeGreaterThan(100)
      expect(outcome.gap).toBeLessThan(2)
      expect(outcome.cursor).toBeLessThanOrEqual(outcome.index)
      expect(outcome.index - outcome.cursor).toBeLessThan(10)
    }
  } finally {
    await browser.close()
  }
}, 30000)