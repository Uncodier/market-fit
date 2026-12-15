/** @jest-environment node */
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import { Download, UploadCloud } from "@/app/components/ui/icons"
import { ListToolbar } from "@/app/components/ui/list-toolbar"
import { ToolbarIconButton } from "@/app/components/ui/toolbar-icon-button"

it("gives central tools one transparent outline at the height of secondary controls", async () => {
  const markup = renderToStaticMarkup(<>
    <ListToolbar
      actions={<>
        <ToolbarIconButton label="Import"><UploadCloud /></ToolbarIconButton>
        <ToolbarIconButton label="Export"><Download /></ToolbarIconButton>
      </>}
      search={<button className="h-10">Search</button>}
      controls={<ToolbarIconButton variant="secondary" className="md:h-9 md:w-9" label="View options"><Download /></ToolbarIconButton>}
    />
    <ToolbarIconButton label="Editor action"><Download /></ToolbarIconButton>
  </>)
  const { css } = await postcss([tailwindcss({ ...config, content: [
    "./app/components/ui/list-toolbar.tsx",
    { raw: markup, extension: "html" },
  ] })])
    .process(readFileSync("app/globals.css", "utf8"), { from: undefined })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 600 } })
    await page.setContent(`<style>${css}\n[data-toolbar-zone="tools"] button { transition: none !important; }</style>${markup}`)
    const getStyle = (locator: ReturnType<typeof page.locator>) => locator.evaluate(el => {
      const style = getComputedStyle(el)
      return { border: style.borderTopWidth, radius: parseFloat(style.borderTopLeftRadius),
        width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height, background: style.backgroundColor }
    })
    const tools = page.locator('[data-toolbar-zone="tools"]')
    const capsule = await getStyle(tools)
    expect(capsule.border).toBe("1px")
    expect(capsule.radius).toBeGreaterThanOrEqual(capsule.height / 2)
    expect(capsule.background).toBe("rgba(0, 0, 0, 0)")
    expect(capsule.height).toBe(36)
    expect(capsule.height).toBe((await getStyle(page.getByRole("button", { name: "View options" }))).height)
    expect(capsule.height).toBeLessThan((await getStyle(page.getByRole("button", { name: "Search" }))).height)
    expect(await tools.getByRole("button").count()).toBe(2)
    for (const name of ["Import", "Export"]) {
      const button = tools.getByRole("button", { name })
      const style = await getStyle(button)
      expect(style.border).toBe("0px")
      expect(style.width).toBe(style.height)
      expect(style.background).toBe("rgba(0, 0, 0, 0)")
      await button.hover()
      expect((await getStyle(button)).background).toBe("rgba(0, 0, 0, 0)")
    }
    for (const name of ["View options", "Editor action"]) {
      expect((await getStyle(page.getByRole("button", { name }))).border).toBe("0px")
    }
  } finally { await browser.close() }
})