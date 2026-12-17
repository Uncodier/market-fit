/** @jest-environment node */

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import tailwindConfig from "@/tailwind.config"
import { RecordDocumentView } from "@/app/records/[id]/components/RecordDocumentView"
import { insightRecord, previewField } from "./insights-test-fixtures"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: null }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {}, loading: false }) }))
jest.mock("@/app/records/[id]/components/use-relation-options", () => ({
  useRelationOptions: () => ({ relationOptions: {}, relationErrors: {}, handleSearchChange: jest.fn() }),
}))

it.each([chromium, webkit].map(engine => [engine.name(), engine] as const))("keeps long fields and previews inside the document scroll area in %s", async (_name, engine) => {
  const record = insightRecord({ data: { Concept: "Idea", Notes: "Short description" } })
  const fields = [{ ...previewField }, { id: "notes", name: "Notes", type: "description" }]
  record.category = {
    id: record.category_id, site_id: record.site_id, name: "Ideas", description: null, icon: null,
    created_at: record.created_at, updated_at: record.updated_at, template_fields: fields,
  }
  const markup = renderToStaticMarkup(<RecordDocumentView record={record} title={record.title}
    editor={null} status={record.status} formData={record.data} relationsData={{}}
    onTitleChange={jest.fn()} onFieldChange={jest.fn()} onStatusChange={jest.fn()} onCategoryPropertyChange={async () => {}} />)
  const { css } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup, extension: "html" }] })])
    .process("@tailwind base; @tailwind utilities;", { from: undefined })
  const propertiesCss = readFileSync(resolve("app/records/[id]/components/record-dynamic-form.module.css"), "utf8")
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ offline: true })
    for (const width of [375, 1024]) {
      await page.setViewportSize({ width, height: 640 })
      await page.setContent(`<!doctype html><style>${css}\n${propertiesCss}</style><main style="position:absolute;inset:0;--workspace-header-height:64px">${markup}</main>`)
      for (const name of ["Concept", "Notes"]) {
        const field = page.getByRole("textbox", { name })
        const shortHeight = (await field.boundingBox())!.height
        await field.fill("Long text that wraps across several lines. ".repeat(100))
        expect((await field.boundingBox())!.height).toBeGreaterThan(shortHeight)
        expect(await field.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
      }
      const image = (await page.getByRole("img", { name: "AI generated preview for Concept" }).boundingBox())!
      const concept = (await page.getByRole("textbox", { name: "Concept" }).boundingBox())!
      const notes = (await page.getByRole("textbox", { name: "Notes" }).boundingBox())!
      const label = (await page.getByRole("button", { name: "Edit category property: Concept" }).boundingBox())!
      const handle = (await page.getByRole("button", { name: "Reorder Concept" }).boundingBox())!
      if (width === 1024) {
        expect(Math.abs(label.y - concept.y)).toBeLessThanOrEqual(1)
        expect(Math.abs(handle.y - concept.y)).toBeLessThanOrEqual(1)
      } else {
        expect(label.y + label.height).toBeLessThanOrEqual(concept.y + 1)
      }
      expect(image.height).toBeCloseTo(image.width, 0)
      expect(image.y).toBeGreaterThan(concept.y + concept.height)
      expect(notes.y).toBeGreaterThan(image.y + image.height)
      // The document, not the outer page, owns the scroll range even with tall properties.
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(640)
      const bottomGap = await page.getByTestId("record-document-scroll").evaluate(scroller => {
        scroller.scrollTop = scroller.scrollHeight
        const content = scroller.firstElementChild!.lastElementChild!
        return scroller.getBoundingClientRect().bottom - content.getBoundingClientRect().bottom
      })
      expect(Math.abs(bottomGap - (width < 768 ? 16 : 32))).toBeLessThan(1)
    }
  } finally {
    await browser.close()
  }
}, 30_000)