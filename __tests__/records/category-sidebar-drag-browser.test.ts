/** @jest-environment node */
import { readFileSync } from "node:fs"
import path from "node:path"
import { chromium, type Browser, type Page } from "playwright"
import ts from "typescript"

function fixtureScript() {
  const source = (file: string) => ts.transpileModule(readFileSync(path.resolve(__dirname, file), "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const library = (pkg: string, file: string) => readFileSync(path.join(path.dirname(require.resolve(`${pkg}/package.json`)), file), "utf8")
  const component = "../../app/records/components/SortableRecordCategories"
  // In-memory CommonJS, as in grouped-card-drag-browser: only these client modules are loadable.
  const modules = {
    react: library("react", "cjs/react.production.js"),
    "react/jsx-runtime": library("react", "cjs/react-jsx-runtime.production.js"),
    "react-dom": library("react-dom", "cjs/react-dom.production.js"),
    "react-dom/client": library("react-dom", "cjs/react-dom-client.production.js"),
    scheduler: library("scheduler", "cjs/scheduler.production.js"),
    "@hello-pangea/dnd": library("@hello-pangea/dnd", "dist/dnd.min.js"),
    sonner: readFileSync(require.resolve("sonner"), "utf8"),
    "../lib/sidebar-category-order": source("../../app/records/lib/sidebar-category-order.ts"),
    "./use-sidebar-category-mouse": source("../../app/records/components/use-sidebar-category-mouse.ts"),
    [component]: source(`${component}.tsx`),
    fixture: source("category-sidebar-drag-browser-fixture.tsx"),
  }
  return `(() => {
    const sources = ${JSON.stringify(modules)}, cache = new Map();
    function require(id) {
      if (!Object.hasOwn(sources, id)) throw new Error('Unexpected browser dependency: ' + id);
      if (cache.has(id)) return cache.get(id).exports;
      const module = { exports: {} }; cache.set(id, module);
      new Function('module', 'exports', 'require', sources[id])(module, module.exports, require);
      return module.exports;
    }
    require('fixture');
  })();`
}

const initialOrder = ["Accounts", "Customers", "Vendors", "Projects", "Plans", "Reviews"]
const buttons = (page: Page) => page.locator("nav [data-category-row] > button:first-child")
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const dragging = (page: Page, id: string) => page.locator(`[data-rfd-draggable-id="${id}"][style*="fixed"]`)

async function mouseDrag(page: Page, from: string, to: string, expectedSubtree: string[]) {
  const start = (await button(page, from).boundingBox())!
  const end = (await button(page, to).boundingBox())!
  // Start on the empty part of the category button, not the label or a grip.
  const x = start.x + start.width * 0.75, y = start.y + start.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 10, y)
  await dragging(page, from).waitFor()
  await page.mouse.move(x, end.y + end.height / 2, { steps: 12 })
  await page.waitForFunction(({ from, targetY }) => {
    const row = Array.from(document.querySelectorAll("nav button")).find(el => el.textContent === from)
    return row && Math.abs(row.getBoundingClientRect().y - targetY) < 2
  }, { from, targetY: end.y })
  // The fixed element follows the pointer with the subtree inside it, not just the parent label.
  expect(await dragging(page, from).getByRole("button").allTextContents()).toEqual(expectedSubtree)
  await page.mouse.up()
  await dragging(page, from).waitFor({ state: "detached" })
}

describe("Records category buttons in offline Chromium", () => {
  let browser: Browser, page: Page, script: string
  let requests: string[], errors: string[]
  beforeAll(async () => {
    script = fixtureScript()
    browser = await chromium.launch()
  })
  afterAll(async () => { await browser?.close() })
  beforeEach(async () => {
    requests = []; errors = []
    page = await browser.newPage({ offline: true, serviceWorkers: "block", viewport: { width: 800, height: 600 } })
    page.setDefaultTimeout(3000)
    page.on("request", request => requests.push(request.url()))
    page.on("pageerror", error => errors.push(error.message))
    await page.setContent(`<!doctype html><style>
      nav { margin: 24px; width: 260px } nav button { display: block; width: 100%; height: 36px; text-align: left }
      [data-rfd-draggable-id] [data-rfd-droppable-id] { margin-left: 16px }
    </style><main></main>`)
    await page.addScriptTag({ content: script })
    await button(page, "Accounts").waitFor()
    expect(await buttons(page).allTextContents()).toEqual(initialOrder)
  })
  afterEach(async () => {
    await page?.close()
    expect(requests).toEqual([])
    expect(errors).toEqual([])
  })

  const saves = async () => JSON.parse((await page.locator("#orders").textContent())!)
  const moves = async () => JSON.parse((await page.locator("#moves").textContent())!)

  async function hoverWithCategory(source: string, target: string) {
    const start = (await button(page, source).boundingBox())!
    const dest = (await button(page, target).boundingBox())!
    const x = start.x + start.width / 2, y = start.y + start.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 12, y, { steps: 3 })
    await page.mouse.move(dest.x + dest.width / 2, dest.y + dest.height / 2, { steps: 8 })
  }

  it("moves a root and its children using the category button, without selecting it", async () => {
    await mouseDrag(page, "Accounts", "Projects", ["Accounts", "Customers", "Vendors"])
    expect(await saves()).toEqual([["offline-site", null, ["Accounts", "Projects"], ["Projects", "Accounts"]]])
    expect(await buttons(page).allTextContents()).toEqual(["Projects", "Plans", "Reviews", "Accounts", "Customers", "Vendors"])
    expect(await page.getByRole("navigation").getAttribute("data-selected")).toBeNull()
  })

  it.each([true, false])("reorders only the focused child's siblings with the keyboard (nesting enabled: %s)", async nesting => {
    if (nesting) await button(page, "Enable nesting").click()
    await button(page, "Customers").press("Space")
    await dragging(page, "Customers").waitFor()
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Space")
    await dragging(page, "Customers").waitFor({ state: "detached" })
    expect(await saves()).toEqual([["offline-site", "Accounts", ["Customers", "Vendors"], ["Vendors", "Customers"]]])
    expect(await buttons(page).allTextContents()).toEqual(["Accounts", "Vendors", "Customers", "Projects", "Plans", "Reviews"])
    expect(await page.getByRole("navigation").getAttribute("data-selected")).toBeNull()
  })

  it("does not save or reparent a child dropped over a different parent's children", async () => {
    await mouseDrag(page, "Vendors", "Reviews", ["Vendors"])
    expect(await saves()).toEqual([])
    expect(await buttons(page).allTextContents()).toEqual(initialOrder)
  })

  it("opens a collapsed parent on dwell but commits only on drop inside", async () => {
    await button(page, "Enable nesting").click()
    await button(page, "Toggle Projects").click()
    expect(await button(page, "Plans").count()).toBe(0)
    await hoverWithCategory("Vendors", "Projects")
    const inside = page.locator('[data-category-child-drop="Projects"]')
    await inside.waitFor()
    expect(await button(page, "Toggle Projects").getAttribute("aria-expanded")).toBe("true")
    expect(await button(page, "Plans").isVisible()).toBe(true)
    expect(await moves()).toEqual([])
    await inside.hover()
    await page.mouse.up()
    await page.locator('[data-category-row="Vendors"][data-parent="Projects"]').waitFor()
    expect(await moves()).toEqual([["Vendors", "Projects"]])
    expect(await saves()).toEqual([])
    expect(await page.getByRole("navigation").getAttribute("data-selected")).toBeNull()
  })

  it("nests a whole branch under a leaf on stationary release", async () => {
    await button(page, "Enable nesting").click()
    await hoverWithCategory("Accounts", "Reviews")
    await page.locator('[data-category-child-drop="Reviews"]').waitFor()
    await page.mouse.up()
    await page.locator('[data-category-row="Accounts"][data-parent="Reviews"]').waitFor()
    expect(await page.locator('[data-category-row="Customers"][data-parent="Accounts"]').isVisible()).toBe(true)
    expect(await moves()).toEqual([["Accounts", "Reviews"]])
    expect(await saves()).toEqual([])
    // A branch can be dragged out again even as the sole child of its new parent.
    await hoverWithCategory("Accounts", "Plans")
    await page.locator('[data-category-child-drop="Plans"]').waitFor()
    await page.mouse.up()
    await page.locator('[data-category-row="Accounts"][data-parent="Plans"]').waitFor()
    expect(await moves()).toEqual([["Accounts", "Reviews"], ["Accounts", "Plans"]])
  })

  it("still reorders a sibling on quick release when nesting is enabled", async () => {
    await button(page, "Enable nesting").click()
    await hoverWithCategory("Accounts", "Projects")
    await page.mouse.up()
    expect(await saves()).toEqual([["offline-site", null, ["Accounts", "Projects"], ["Projects", "Accounts"]]])
    expect(await moves()).toEqual([])
  })

  it.each(["escape", "leave"])("clears the armed target on %s without saving", async method => {
    await button(page, "Enable nesting").click()
    await hoverWithCategory("Vendors", "Reviews")
    const zone = page.locator('[data-category-child-drop="Reviews"]')
    await zone.waitFor()
    if (method === "escape") await page.keyboard.press("Escape")
    else await page.mouse.move(600, 400)
    await page.mouse.up()
    await zone.waitFor({ state: "detached" })
    expect(await moves()).toEqual([])
    expect(await saves()).toEqual([])
  })

  it("does not arm or save a drop into a descendant", async () => {
    await button(page, "Enable nesting").click()
    await hoverWithCategory("Accounts", "Vendors")
    await page.waitForTimeout(1500) // Exceed the dwell interval for this negative assertion.
    expect(await page.locator('[data-category-child-drop]').count()).toBe(0)
    await page.mouse.up()
    expect(await moves()).toEqual([])
    expect(await saves()).toEqual([])
  })
})