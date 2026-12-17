/** @jest-environment node */
import { readFileSync } from "node:fs"
import path from "node:path"
import { chromium, type Browser, type Page } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import ts from "typescript"
import config from "@/tailwind.config"

const component = "../../app/records/[id]/components/SortablePropertyRows"
const root = (file: string) => readFileSync(path.resolve(__dirname, file), "utf8")

// An offline component fixture, with installed React and the same sensors/CSS as the record page.
function fixtureScript() {
  const source = (file: string) => ts.transpileModule(root(file), { fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020,
  } }).outputText
  const library = (pkg: string, file: string) => readFileSync(path.join(path.dirname(require.resolve(`${pkg}/package.json`)), file), "utf8")
  const modules = {
    react: library("react", "cjs/react.production.js"),
    "react/jsx-runtime": library("react", "cjs/react-jsx-runtime.production.js"),
    "react-dom": library("react-dom", "cjs/react-dom.production.js"),
    "react-dom/client": library("react-dom", "cjs/react-dom-client.production.js"),
    scheduler: library("scheduler", "cjs/scheduler.production.js"),
    ...Object.fromEntries(["core", "sortable", "utilities", "accessibility"].map(name =>
      [`@dnd-kit/${name}`, library(`@dnd-kit/${name}`, `dist/${name}.cjs.production.min.js`)])),
    "@/lib/utils": source("../../lib/utils.ts"), clsx: readFileSync(require.resolve("clsx"), "utf8"),
    "tailwind-merge": readFileSync(require.resolve("tailwind-merge"), "utf8"),
    "../../lib/field-values": source("../../app/records/lib/field-values.ts"),
    "@/app/components/ui/icons": source("../../app/components/ui/icons/navigation.tsx"),
    "./icon-wrapper": source("../../app/components/ui/icons/icon-wrapper.tsx"),
    [component]: source(`${component}.tsx`), fixture: source("detail-property-drag-fixture.tsx"),
  }
  return `(() => {
    const sources = ${JSON.stringify(modules)}, cache = new Map();
    function require(id) {
      if (!Object.hasOwn(sources, id)) throw new Error('Unexpected browser dependency: ' + id);
      if (cache.has(id)) return cache.get(id).exports;
      const module = { exports: {} }; cache.set(id, module);
      new Function('module', 'exports', 'require', sources[id])(module, module.exports, require);
      return module.exports;
    } require('fixture');
  })();`
}

const handle = (page: Page, field: string) => page.getByRole("button", { name: `Reorder ${field}` })
const center = async (page: Page, field: string) => {
  const box = (await handle(page, field).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const activeDrag = (page: Page) => page.locator('[aria-pressed="true"]')
async function lift(page: Page, field: string) {
  await handle(page, field).press("Space")
  await activeDrag(page).waitFor()
  // dnd-kit attaches its document keyboard listener on the next task after the lift.
  await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
}

describe("dynamic property rows in offline Chromium", () => {
  let browser: Browser, page: Page, script: string, css: string
  beforeAll(async () => {
    script = fixtureScript()
    css = (await postcss([tailwindcss({ ...config, content: [`${component}.tsx`, "detail-property-drag-fixture.tsx"].map(file => ({
      raw: root(file), extension: "tsx",
    })) })]).process("@tailwind base; @tailwind utilities", { from: undefined })).css
    browser = await chromium.launch()
  })
  afterAll(async () => { await browser?.close() })
  beforeEach(async () => {
    page = await browser.newPage({ offline: true, serviceWorkers: "block", hasTouch: true, viewport: { width: 400, height: 420 } })
    page.setDefaultTimeout(3000)
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><main></main>`)
    await page.addScriptTag({ content: script })
    await handle(page, "Amount").waitFor()
  })
  afterEach(async () => { await page?.close() })

  it("moves only the grabbed row by keyboard and restores handle focus; Escape cancels", async () => {
    const grip = handle(page, "Amount")
    await lift(page, "Amount")
    await page.keyboard.press("ArrowDown")
    await page.getByText("Position 2 of 3.", { exact: true }).waitFor()
    await page.keyboard.press("Space")
    await activeDrag(page).waitFor({ state: "detached" })
    expect(await page.getByRole("group").evaluateAll(els => els.map(el => el.getAttribute("aria-label")))).toEqual(["Date", "Amount", "Location"])
    expect(await grip.evaluate(el => document.activeElement === el)).toBe(true)
    await lift(page, "Amount")
    await page.keyboard.press("ArrowDown"); await page.getByText("Position 3 of 3.", { exact: true }).waitFor()
    await page.keyboard.press("Escape")
    await activeDrag(page).waitFor({ state: "detached" })
    expect(JSON.parse((await page.locator("output").getAttribute("data-saves"))!)).toEqual([{ kind: "move", fieldId: "a", targetId: "b", placement: "after" }])
  })

  it.each(["mouse", "touch"] as const)("reorders with a %s handle while keeping an unsaved record value intact", async sensor => {
    const input = page.getByRole("textbox", { name: "Location value" })
    await input.fill("Unsaved on this record")
    const from = await center(page, "Location"), to = await center(page, "Amount")
    if (sensor === "mouse") {
      await page.mouse.move(from.x, from.y); await page.mouse.down()
      await page.mouse.move(from.x, from.y - 10); await activeDrag(page).waitFor()
      await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up()
    } else {
      const cdp = await page.context().newCDPSession(page)
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...touchPoints: { x: number; y: number }[]) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints })
      await touch("touchStart", from); await touch("touchMove", { x: from.x, y: from.y - 10 })
      await activeDrag(page).waitFor(); await touch("touchMove", to); await touch("touchEnd")
    }
    await activeDrag(page).waitFor({ state: "detached" })
    expect(JSON.parse((await page.locator("output").getAttribute("data-saves"))!)).toEqual([{ kind: "move", fieldId: "c", targetId: "a", placement: "before" }])
    expect(await page.getByRole("group").first().getAttribute("aria-label")).toBe("Location")
    expect(await input.inputValue()).toBe("Unsaved on this record")
  })

  it("ignores pointer drops in fixed document content outside the property list", async () => {
    const from = await center(page, "Amount")
    await page.mouse.move(from.x, from.y); await page.mouse.down()
    await page.mouse.move(from.x, from.y + 10); await activeDrag(page).waitFor()
    await page.mouse.move(from.x, 300, { steps: 8 }); await page.mouse.up()
    await activeDrag(page).waitFor({ state: "detached" })
    expect(await page.locator("output").getAttribute("data-saves")).toBe("[]")
  })

  it("rejects a drop if refreshed properties changed order since lift", async () => {
    const from = await center(page, "Amount")
    await page.mouse.move(from.x, from.y); await page.mouse.down()
    await page.mouse.move(from.x, from.y + 10); await activeDrag(page).waitFor()
    // Simulate a prop refresh, not an extra click from the pointer performing the drag.
    await page.evaluate(() => window.dispatchEvent(new Event("fixture:refresh")))
    await page.waitForFunction(() => document.querySelector('[role="group"]')?.getAttribute("aria-label") === "Location")
    await page.mouse.move(from.x, (await center(page, "Date")).y, { steps: 8 }); await page.mouse.up()
    await activeDrag(page).waitFor({ state: "detached" })
    expect(await page.locator("output").getAttribute("data-stale")).toBe("true")
    expect(await page.locator("output").getAttribute("data-saves")).toBe("[]")
  })
})