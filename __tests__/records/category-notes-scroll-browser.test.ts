/** @jest-environment node */
import { readFileSync } from "node:fs"
import path from "node:path"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import ts from "typescript"
import tailwindConfig from "@/tailwind.config"
import { recordsTableBodyClassName, recordsTableContentClassName, recordsTableViewportClassName } from "@/app/records/components/records-table-layout"

const notesSource = readFileSync(path.resolve(__dirname, "../../app/records/components/CategoryMarkdown.tsx"), "utf8")
const scrollport = "[data-records-scrollport]"
const markup = `<!doctype html><div class="h-16">Top bar</div>
  <main class="flex flex-col ${recordsTableViewportClassName}">
    <header class="h-16 shrink-0">Records toolbar</header>
    <div data-records-scrollport class="flex flex-1 flex-col ${recordsTableBodyClassName}">
      <div id="records" class="${recordsTableContentClassName}"></div>
    </div>
  </main>`

function browserScript() {
  const moduleSource = (name: string, file: string) => readFileSync(path.join(
    path.dirname(require.resolve(`${name}/package.json`)), "cjs", file,
  ), "utf8")
  const modules = {
    react: moduleSource("react", "react.production.js"),
    "react/jsx-runtime": moduleSource("react", "react-jsx-runtime.production.js"),
    "react-dom": moduleSource("react-dom", "react-dom.production.js"),
    "react-dom/client": moduleSource("react-dom", "react-dom-client.production.js"),
    scheduler: moduleSource("scheduler", "scheduler.production.js"),
    notes: ts.transpileModule(notesSource, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText,
    "@tiptap/react": "exports.EditorContent = () => null",
    "../[id]/components/RecordToolbar": "exports.RecordToolbar = () => null",
    "react-markdown": "module.exports = () => null",
    "remark-gfm": "module.exports = () => null",
    "@/lib/utils": 'exports.cn = (...classes) => classes.filter(Boolean).join(" ")',
    "@/app/components/ui/textarea": 'exports.Textarea = props => require("react").createElement("textarea", props)',
  }
  return `(() => {
    const sources = ${JSON.stringify(modules)}, cache = Object.create(null);
    function require(name) {
      if (!Object.hasOwn(sources, name)) throw new Error('Unexpected import: ' + name);
      if (cache[name]) return cache[name].exports;
      const module = cache[name] = { exports: {} };
      new Function('module', 'exports', 'require', sources[name])(module, module.exports, require);
      return module.exports;
    }
    const { createElement: h } = require('react');
    const { CategoryMarkdownTable } = require('notes');
    const root = require('react-dom/client').createRoot(document.getElementById('records'));
    window.renderRows = (count) => root.render(h(CategoryMarkdownTable, {
      category: { id: 'collection', site_id: 'site' }, canEdit: true, editor: {}, hasRows: count > 0,
    }, h('div', { 'data-rows': '' }, Array.from({ length: count }, (_, index) =>
      h('div', { key: index, style: { height: '40px', width: '900px' } }, 'Row ' + (index + 1))))));
  })();`
}

const compiled = postcss([tailwindcss({ ...tailwindConfig, content: [
  { raw: markup, extension: "html" }, { raw: notesSource, extension: "tsx" },
] })]).process("@tailwind base; @tailwind utilities;", { from: undefined })

it.each([
  { name: "Chromium", engine: chromium, width: 1024, count: 1 },
  { name: "Chromium touch", engine: chromium, width: 390, count: 50, touch: true },
  { name: "WebKit", engine: webkit, width: 390, count: 50 },
])("pulls notes into view using native scroll in $name with $count rows", async ({ engine, width, count, touch }) => {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ offline: true, hasTouch: touch, viewport: { width, height: 700 } })
    await page.setContent(markup)
    await page.addStyleTag({ content: (await compiled).css })
    await page.addScriptTag({ content: browserScript() })
    await page.evaluate(count => (window as unknown as { renderRows(count: number): void }).renderRows(count), count)

    const list = page.locator(scrollport)
    const notes = page.getByRole("region", { name: "Category notes" })
    const toolbar = page.getByText("Records toolbar")
    const row = page.getByText("Row 1", { exact: true })
    await row.waitFor()
    const listBox = (await list.boundingBox())!
    const toolbarBox = await toolbar.boundingBox()
    const originalRow = (await row.boundingBox())!
    const edge = await list.evaluate(element => element.scrollTop)
    const initialNotes = (await notes.boundingBox())!
    expect(edge).toBeGreaterThan(0)
    expect(initialNotes.y + initialNotes.height).toBeLessThanOrEqual(listBox.y)

    if (touch) {
      const input = await page.context().newCDPSession(page)
      const x = listBox.x + 80, y = listBox.y + 80
      await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
      for (const dy of [12, 28, 48, edge + 24]) {
        await input.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + dy }] })
      }
      await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      await input.detach()
    } else {
      await page.mouse.move(listBox.x + 80, listBox.y + 80)
      await page.mouse.wheel(0, -(edge + 8))
    }
    await page.waitForFunction(selector => document.querySelector(selector)?.scrollTop === 0, scrollport)
    const revealedNotes = (await notes.boundingBox())!
    expect(revealedNotes.y).toBeGreaterThanOrEqual(listBox.y)
    expect((await row.boundingBox())!.y).toBeCloseTo(originalRow.y + edge)
    expect(await toolbar.boundingBox()).toEqual(toolbarBox)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)

    await page.mouse.move(listBox.x + 80, listBox.y + 100)
    await page.mouse.wheel(0, edge)
    await page.waitForFunction(({ selector, edge }) => document.querySelector(selector)?.scrollTop === edge,
      { selector: scrollport, edge })
    expect((await notes.boundingBox())!.y).toBe(initialNotes.y)

    await page.evaluate(() => (window as unknown as { renderRows(count: number): void }).renderRows(0))
    await row.waitFor({ state: "detached" })
    expect(await list.evaluate(element => element.scrollTop)).toBe(0)
    expect((await notes.boundingBox())!.y).toBeGreaterThanOrEqual(listBox.y)
  } finally {
    await browser.close()
  }
}, 30_000)