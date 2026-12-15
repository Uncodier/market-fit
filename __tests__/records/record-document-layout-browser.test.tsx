/** @jest-environment node */

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium } from "playwright"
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
  category: { template_fields: [
    { id: "price", name: "price", label, type: "text" },
    { id: "features", name: "features", label: "Features", type: "description" },
  ] },
} as RecordItem

it("keeps a record title, properties and body aligned on wide and narrow document panes", async () => {
  const props = {
    editor: null, title: "Untitled Record", status: "draft", formData: {}, relationsData: {},
    onTitleChange: jest.fn(), onFieldChange: jest.fn(), onStatusChange: jest.fn(),
  }
  const markup = renderToStaticMarkup(<>
    <div id="with-template"><RecordDocumentView {...props} record={record} /></div>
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
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
    await page.setContent(markup)
    await page.addStyleTag({ content: `${css}\n${propertiesCss}\n${editorCss}` })

    const pane = page.locator("#with-template")
    const title = pane.getByRole("textbox", { name: "Title", exact: true })
    const titleLabel = pane.getByText("Title", { exact: true })
    const property = pane.getByText(label, { exact: true })
    const value = pane.getByRole("textbox", { name: label })
    const features = pane.getByRole("textbox", { name: "Features" })
    const body = pane.getByText("Document body")
    const wide = (await features.boundingBox())!
    const propertyBox = (await property.boundingBox())!
    const valueBox = (await value.boundingBox())!
    expect(wide.width).toBe(720)
    expect(wide.x + wide.width / 2).toBe(720)
    expect(await title.evaluate(el => getComputedStyle(el).fontSize)).toBe(await value.evaluate(el => getComputedStyle(el).fontSize))
    expect((await title.boundingBox())?.x).toBe(valueBox.x)
    expect((await titleLabel.boundingBox())?.x).toBe(propertyBox.x)
    expect((await page.locator("#without-template").getByRole("textbox", { name: "Title", exact: true }).boundingBox())?.x).toBe(valueBox.x)
    expect(propertyBox.x + propertyBox.width).toBeLessThan(valueBox.x)
    expect(propertyBox.y - valueBox.y).toBeLessThan(10)
    expect((await body.boundingBox())?.x).toBe(wide.x)

    // A narrow document pane at desktop viewport width (e.g. with a side panel).
    await pane.evaluate(el => { el.style.width = "380px" })
    expect((await titleLabel.boundingBox())!.y).toBeLessThan((await title.boundingBox())!.y)
    expect((await property.boundingBox())!.y).toBeLessThan((await value.boundingBox())!.y)
    expect((await value.boundingBox())?.width).toBe((await title.boundingBox())?.width)
    expect(await pane.evaluate(el => el.scrollWidth)).toBe(380)

    await pane.evaluate(el => { el.style.removeProperty("width") })
    await page.setViewportSize({ width: 360, height: 800 })
    expect((await title.boundingBox())?.x).toBe(16)
    expect((await title.boundingBox())?.width).toBe(328)
    expect(await pane.evaluate(el => el.scrollWidth)).toBe(360)
  } finally {
    await browser.close()
  }
}, 30_000)