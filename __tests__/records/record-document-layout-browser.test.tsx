/** @jest-environment node */

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import tailwindConfig from "@/tailwind.config"
import type { RecordItem } from "@/app/records/actions"
import { RecordDocumentView } from "@/app/records/[id]/components/RecordDocumentView"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/records/[id]/components/use-relation-options", () => ({
  useRelationOptions: () => ({ relationOptions: {}, relationErrors: {} }),
}))
jest.mock("@/app/records/[id]/components/TableWidget", () => ({ TableWidget: () => null }))
jest.mock("@/app/records/[id]/components/AIFieldPreview", () => ({ AIFieldPreview: () => null }))
jest.mock("@tiptap/react", () => ({ EditorContent: ({ className }: { className?: string }) => (
  <div className={className}><div className="tiptap ProseMirror"><p>Document body</p></div></div>
) }))

const label = "Average Market Price"
const record = {
  site_id: "site",
  category: { id: "products", name: "Products", template_fields: [
    { id: "price", name: "price", label, type: "text" },
    { id: "features", name: "features", label: "Features", type: "description" },
    { id: "quantity", name: "quantity", label: "Quantity", type: "number" },
    { id: "file", name: "file", label: "Attachment", type: "file" },
    { id: "stage", name: "stage", label: "Stage", type: "select", options: ["Ready"] },
    { id: "tags", name: "tags", label: "Tags", type: "select", multiple: true, options: ["Review", "Approved"] },
  ] },
} as RecordItem

const props = {
  editor: null, title: "Untitled Record", status: "draft", formData: {}, relationsData: {},
  onTitleChange: jest.fn(), onFieldChange: jest.fn(), onStatusChange: jest.fn(),
}

it.each([{ name: "Chromium", engine: chromium }, { name: "WebKit", engine: webkit }])(
  "keeps the document title, property columns and body aligned ($name)", async ({ engine }) => {
  const markup = renderToStaticMarkup(<>
    <div id="with-template"><RecordDocumentView {...props} record={record} formData={{ stage: "Ready", tags: ["Review", "Approved"],
      quantity: 10, file: "https://example.com/brief.pdf", features: "A long description. ".repeat(15) }} onCategoryPropertyChange={async () => {}} /></div>
    <div id="without-template"><RecordDocumentView {...props} record={{ ...record, category: undefined }} /></div>
  </>)
  const { css } = await postcss([tailwindcss({
    ...tailwindConfig,
    content: [
      { raw: markup, extension: "html" },
      { raw: readFileSync(resolve("app/records/[id]/components/RecordDocumentView.tsx"), "utf8"), extension: "tsx" },
    ],
  })])
    .process("@tailwind base; @tailwind utilities;", { from: undefined })
  const propertiesCss = readFileSync(resolve("app/records/[id]/components/record-dynamic-form.module.css"), "utf8")
  const editorCss = readFileSync(resolve("app/content/styles/editor.css"), "utf8")
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
    await page.setContent(markup)
    await page.addStyleTag({ content: `${css}\n${propertiesCss}\n${editorCss}` })

    const pane = page.locator("#with-template")
    const title = pane.getByRole("textbox", { name: "Title", exact: true })
    const status = pane.getByRole("combobox", { name: "Record status" })
    const property = pane.getByText(label, { exact: true })
    const value = pane.getByRole("textbox", { name: label })
    const features = pane.getByRole("textbox", { name: "Features" })
    const body = pane.getByText("Document body")
    const wide = (await title.boundingBox())!
    const propertyBox = (await property.boundingBox())!
    const valueBox = (await value.boundingBox())!
    expect(wide.width).toBe(720)
    expect(wide.x + wide.width / 2).toBe(720)
    expect(await pane.getByRole("heading", { name: props.title, level: 1 }).count()).toBe(1)
    expect(await title.evaluate(el => getComputedStyle(el).fontSize)).toBe("40px")
    expect(await pane.getByRole("button", { name: `Reorder ${label}` }).count()).toBe(1)
    expect((await status.boundingBox())!.y).toBeGreaterThan(wide.y + wide.height)
    expect((await status.boundingBox())!.x).toBe(valueBox.x)
    expect((await features.boundingBox())!.x).toBe(valueBox.x)
    expect((await features.boundingBox())!.width).toBe(valueBox.width)
    expect((await page.locator("#without-template").getByRole("textbox", { name: "Title", exact: true }).boundingBox())?.x).toBe(wide.x)
    expect(propertyBox.x + propertyBox.width).toBeLessThan(valueBox.x)
    const right = async (element: typeof property) => element.evaluate(el => el.getBoundingClientRect().right)
    const statusLabel = pane.getByText("Status", { exact: true })
    const centerY = (element: typeof property) => element.evaluate(el => {
      const box = el.getBoundingClientRect()
      return box.top + box.height / 2
    })
    const expectLabelCentered = async (name: string) => {
      const edit = pane.getByRole("button", { name: `Edit category property: ${name}`, exact: true })
      const center = await centerY(edit)
      for (const item of [edit.getByText(name, { exact: true }), edit.locator("svg"), pane.getByRole("button", { name: `Reorder ${name}`, exact: true })]) {
        expect(Math.abs(await centerY(item) - center)).toBeLessThanOrEqual(1)
      }
      return center
    }
    for (const name of [property, pane.getByText("Features", { exact: true })]) {
      expect(await right(name)).toBe(await right(statusLabel))
      expect(await name.evaluate(el => getComputedStyle(el).textAlign)).toBe("right")
    }
    const expectValuesOnLeft = async () => {
      for (const field of [value, features, pane.getByRole("spinbutton", { name: "Quantity" }), status.locator("div > span")]) {
        expect(await field.evaluate(el => getComputedStyle(el).textAlign)).toBe("left")
      }
      const file = pane.getByRole("link", { name: "brief.pdf" })
      expect((await file.boundingBox())!.x).toBe((await file.locator("..").boundingBox())!.x)
    }
    await expectValuesOnLeft()
    const expectChipsOnLeft = async () => {
      const stage = pane.getByRole("group", { name: "Stage", exact: true })
      const chip = stage.getByText("Ready", { exact: true })
      const firstTag = pane.getByText("Review", { exact: true })
      for (const item of [chip, firstTag]) {
        expect((await item.boundingBox())!.x).toBe((await item.locator("..").boundingBox())!.x)
      }
      expect(await right(chip)).toBeLessThan((await stage.getByRole("button", { name: "Clear selection" }).boundingBox())!.x)
      expect(await right(firstTag)).toBeLessThan((await pane.getByText("Approved", { exact: true }).boundingBox())!.x)
    }
    await expectChipsOnLeft()
    expect(Math.abs(await centerY(statusLabel) - await centerY(status))).toBeLessThanOrEqual(1)
    for (const [name, control] of [[label, value], ["Features", features]] as const) {
      expect(Math.abs(await expectLabelCentered(name) - await centerY(control))).toBeLessThanOrEqual(1)
    }
    expect((await body.boundingBox())?.x).toBe(wide.x)
    expect(await body.evaluate(el => getComputedStyle(el).textAlign)).toBe("justify")
    expect(await title.evaluate(el => getComputedStyle(el).textAlign)).toBe("start")

    // Renaming the widest property should redistribute space across all rows.
    expect(propertyBox.height).toBe((await statusLabel.boundingBox())!.height)
    const labelText = await property.elementHandle()
    await labelText!.evaluate(el => { el.textContent = "Price" })
    const expanded = (await value.boundingBox())!
    expect(expanded.width).toBeGreaterThan(valueBox.width)
    expect((await status.boundingBox())!.x).toBe(expanded.x)
    expect((await features.boundingBox())!.x).toBe(expanded.x)
    await labelText!.evaluate(el => { el.textContent = "Reference".repeat(20) })
    expect((await value.boundingBox())!.width).toBeGreaterThan(wide.width / 2)
    expect(await labelText!.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await labelText!.evaluate((el, text) => { el.textContent = text }, label)

    const longTitle = "A long inline document heading ".repeat(10)
    await title.fill(longTitle)
    expect((await title.boundingBox())!.height).toBeGreaterThan(wide.height * 2)
    expect(await title.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
    await title.fill("Short")
    expect((await title.boundingBox())!.height).toBe(wide.height)

    // A narrow document pane at desktop viewport width (e.g. with a side panel).
    await pane.evaluate(el => { el.style.width = "380px" })
    expect((await property.boundingBox())!.y).toBeLessThan((await value.boundingBox())!.y)
    expect((await value.boundingBox())?.width).toBe((await title.boundingBox())?.width)
    expect(await right(property)).toBe(await right(statusLabel))
    await expectLabelCentered("Features")
    expect(await pane.evaluate(el => el.scrollWidth)).toBe(380)

    await pane.evaluate(el => { el.style.removeProperty("width") })
    await page.setViewportSize({ width: 360, height: 800 })
    expect((await title.boundingBox())?.x).toBe(16)
    expect((await title.boundingBox())?.width).toBe(328)
    expect(await pane.evaluate(el => el.scrollWidth)).toBe(360)
    await expectValuesOnLeft()
    await expectChipsOnLeft()
  } finally {
    await browser.close()
  }
}, 30_000)

it("fits saved values and reflows them on pane resize without native field-sizing (older Safari)", async () => {
  const word = "reference".repeat(20)
  const paragraph = "A description across multiple lines. ".repeat(15) + "\nFinal paragraph.\n"
  const markup = renderToStaticMarkup(<RecordDocumentView {...props} record={record} title={word}
    formData={{ price: word, features: paragraph }} />)
  const { css } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup, extension: "html" }] })])
    .process("@tailwind base; @tailwind utilities;", { from: undefined })
  // Current WebKit supports field-sizing, so exercise the shipped base rules without the enhancement.
  const base = postcss.parse(readFileSync(resolve("app/records/[id]/components/record-dynamic-form.module.css"), "utf8"))
  base.walkAtRules("supports", rule => { if (rule.params === "(field-sizing: content)") rule.remove() })
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 900 } })
    await page.setContent(markup)
    await page.addStyleTag({ content: `${css}\n${base}` })
    const title = page.getByRole("textbox", { name: "Title", exact: true })
    const wideTitle = (await title.boundingBox())!
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 900 })
      for (const name of ["Title", label, "Features"]) {
        const field = page.getByRole("textbox", { name, exact: true })
        const [height, overflow, horizontalOverflow] = await field.evaluate(el => [el.clientHeight, el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth])
        expect(height).toBeGreaterThan(40)
        expect(overflow).toBeLessThanOrEqual(1)
        expect(horizontalOverflow).toBeLessThanOrEqual(1)
      }
    }
    expect((await title.boundingBox())!.height).toBeGreaterThan(wideTitle.height)
  } finally {
    await browser.close()
  }
}, 30_000)