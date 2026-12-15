/** @jest-environment node */

import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, devices, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import tailwindConfig from "@/tailwind.config"
import type { RecordItem } from "@/app/records/actions"
import { RecordPropertyCell } from "@/app/records/components/RecordPropertyEditor"
import { descriptionProperty, titleProperty } from "@/app/records/lib/record-properties"

const title = "Campaign management for international marketing teams"
const record: RecordItem = {
  id: "record", site_id: "site", category_id: "category", title,
  description: "Plan and coordinate the upcoming product launch", status: "draft",
  data: {}, relations: {}, created_at: "2026-06-12T12:00:00Z", updated_at: "2026-06-12T12:00:00Z",
}

it("reveals the row actions above full-width labels without moving or resizing them", async () => {
  const markup = renderToStaticMarkup(<div className="group/record flex w-96">
    <div className="w-56"><RecordPropertyCell record={record} property={titleProperty} onSave={async () => ({})} onOpen={() => {}} /></div>
    <div className="w-40"><RecordPropertyCell record={record} property={descriptionProperty} onSave={async () => ({})} /></div>
  </div>)
  const { css } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup, extension: "html" }] })])
    .process("@tailwind base; @tailwind utilities;", { from: undefined })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true, reducedMotion: "reduce" })
    await page.setContent(markup)
    await page.addStyleTag({ content: `:root { --card: 0 0% 100%; --accent: 215 33% 95%; } ${css}` })

    const open = page.getByRole("button", { name: `Open record: ${title}` })
    const overlay = open.locator("..")
    const titleLabel = page.getByText(title, { exact: true })
    const notesLabel = page.getByText(record.description!, { exact: true })
    const notesButton = notesLabel.locator("..")
    const notesOverlay = notesButton.locator("+ span")
    const labelBox = await titleLabel.boundingBox()
    const notesBox = await notesLabel.boundingBox()
    expect(labelBox?.width).toBe(208)
    expect(notesBox?.width).toBe(144)
    expect(await overlay.evaluate(el => getComputedStyle(el).opacity)).toBe("0")
    expect(await open.evaluate(el => getComputedStyle(el).pointerEvents)).toBe("none")

    await titleLabel.hover({ position: { x: 10, y: 8 } })
    const actionBox = (await open.boundingBox())!
    expect(actionBox.x).toBeLessThan(labelBox!.x + labelBox!.width)
    expect(await overlay.evaluate(el => getComputedStyle(el).backgroundImage)).toContain("linear-gradient")
    expect(await overlay.evaluate(el => getComputedStyle(el).opacity)).toBe("1")
    expect(await open.evaluate(el => getComputedStyle(el).pointerEvents)).toBe("auto")
    await open.click({ trial: true })
    expect(await titleLabel.boundingBox()).toEqual(labelBox)

    await notesLabel.hover({ position: { x: 10, y: 8 } })
    expect(await notesOverlay.evaluate(el => getComputedStyle(el).opacity)).toBe("1")
    expect(await notesOverlay.evaluate(el => getComputedStyle(el).pointerEvents)).toBe("none")
    expect(await notesLabel.boundingBox()).toEqual(notesBox)

    await page.mouse.move(500, 200)
    await open.focus()
    expect(await overlay.evaluate(el => getComputedStyle(el).opacity)).toBe("1")
  } finally {
    await browser.close()
  }
}, 30_000)

it("keeps touch rows free of overlays while leaving Open and editable labels tappable", async () => {
  const markup = renderToStaticMarkup(<>{["First", "Second"].map(title => <div key={title} className="group/record w-56">
    <RecordPropertyCell record={{ ...record, title }} property={titleProperty} onSave={async () => ({})} onOpen={() => {}} />
    <RecordPropertyCell record={{ ...record, title }} property={descriptionProperty} onSave={async () => ({})} />
  </div>)}</>)
  const { css } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup, extension: "html" }] })])
    .process("@tailwind base; @tailwind utilities;", { from: undefined })
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ ...devices["iPad (gen 7)"], offline: true })
    page.setDefaultTimeout(5_000)
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">${markup}`)
    await page.addStyleTag({ content: css })
    expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true)
    for (const title of ["First", "Second"]) {
      const open = page.getByRole("button", { name: `Open record: ${title}` })
      const label = page.getByRole("button", { name: `Edit Title for ${title}` })
      const notes = page.getByRole("button", { name: `Edit Description for ${title}` })
      await notes.tap()
      expect(await notes.locator("+ span").isVisible()).toBe(false)
      expect(await open.locator("..").evaluate(el => getComputedStyle(el).backgroundImage)).toBe("none")
      const box = (await label.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual((await open.boundingBox())!.x)
      await open.tap()
    }
  } finally {
    await browser.close()
  }
}, 30_000)