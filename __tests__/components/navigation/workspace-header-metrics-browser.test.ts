/** @jest-environment node */
import { readFileSync } from "node:fs"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"

const source = (file: string) => readFileSync(file, "utf8")
const markup = `
  <div data-workspace-chrome="breadcrumbs" id="shell">
    <header class="fixed inset-x-0 top-0 h-[var(--topbar-height)]">
      <div id="topbar-row" class="h-[var(--workspace-header-height)]"></div>
      <div class="hidden h-[var(--workspace-breadcrumb-height)] md:block"></div>
    </header>
    <div id="spacer" class="h-[var(--topbar-height)]"></div>
    <div class="flex">
      <div id="apps" class="h-[var(--workspace-header-height)] w-16 border-b"></div>
      <div id="toolbar" class="flex min-h-[var(--workspace-header-height)] items-center border-b">
        <div class="md:py-2"><button class="h-10">Search</button></div>
      </div>
    </div>
    <div id="offset" class="fixed top-[calc(var(--topbar-height)+var(--workspace-header-height))]"></div>
    <div id="chat" data-lock-workspace-header-height class="border-b flex-none h-[var(--workspace-header-height)]" style="height: 200px"></div>
  </div>
  <main style="--topbar-height: 0px">
    <div id="artifact-offset" class="pt-[calc(var(--topbar-height)+var(--workspace-header-height))]"></div>
  </main>`

let css: string
beforeAll(async () => {
  const result = await postcss([tailwindcss({ ...config, content: [
    { raw: markup, extension: "html" },
  ] })]).process(source("app/globals.css"), { from: undefined })
  css = `${result.css}\n${source("app/safari-fix.css")}`
})

it.each([chromium, webkit].map(engine => ({ name: engine.name(), engine })))("keeps workspace chrome and dependent offsets aligned in $name", async ({ name, engine }) => {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    await page.setContent(`<html class="${name === "webkit" ? "safari" : ""}"><style>${css}</style><body>${markup}</body></html>`)
    const measure = () => page.evaluate(() => {
      const bounds = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      return [bounds("header").height, bounds("#topbar-row").height, bounds("#spacer").height,
        bounds("#apps").bottom, bounds("#toolbar").bottom, bounds("#offset").top, bounds("#artifact-offset").height]
    })

    expect(await measure()).toEqual([105, 64, 105, 169, 169, 169, 64])
    await page.setViewportSize({ width: 390, height: 800 })
    expect(await measure()).toEqual([64, 64, 64, 128, 128, 128, 64])
    await page.setViewportSize({ width: 1200, height: 800 })
    await page.locator("#shell").evaluate(el => el.setAttribute("data-workspace-chrome", "standard"))
    await page.locator("header > :last-child").evaluate(el => el.remove())
    expect(await measure()).toEqual([64, 64, 64, 128, 128, 128, 64])
    await page.evaluate(() => document.documentElement.style.setProperty("--workspace-header-height", "72px"))
    expect(await measure()).toEqual([72, 72, 72, 144, 144, 144, 72])
    if (name === "webkit") {
      expect(await page.locator("#chat").evaluate(el => el.getBoundingClientRect().height)).toBe(72)
    }
  } finally {
    await browser.close()
  }
})