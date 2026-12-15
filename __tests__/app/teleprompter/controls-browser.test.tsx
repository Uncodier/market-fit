/** @jest-environment node */
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import { Reader } from "@/app/teleprompter/Reader"

jest.mock("@/app/assets/actions", () => ({}))

it.each([chromium, webkit])('renders equal circular controls on narrow and wide screens', async engine => {
  const raw = renderToStaticMarkup(<Reader initialText="A short script." />)
  const css = (await postcss([tailwindcss({ ...config, content: [{ raw, extension: 'html' }] })])
    .process(readFileSync('app/globals.css', 'utf8'), { from: undefined })).css
  const browser = await engine.launch()
  try {
    const page = await browser.newPage()
    await page.setContent(`<!doctype html><html class="${engine === webkit ? 'safari' : ''}"><style>${css}</style>${raw}</html>`)
    for (const path of ['app/safari-fix.css', 'app/styles/mobile-primary-buttons.css']) await page.addStyleTag({ path })
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      const diameter = width < 768 ? 48 : 32
      const edit = page.getByRole('button', { name: 'Edit script' })
      const label = await edit.getByText('Edit script').boundingBox()
      const pencil = await edit.locator('svg').boundingBox()
      expect(label!.x - (pencil!.x + pencil!.width)).toBeCloseTo(8)
      expect(await page.getByRole('button', { name: 'Play', exact: true }).innerText()).toBe('Play')
      const boxes = await page.getByRole('button').filter({ hasNotText: /Edit script|^Play$/ }).evaluateAll(buttons => buttons.map(button => {
        const { width, height } = button.getBoundingClientRect()
        return { name: button.getAttribute('aria-label'), width, height, radius: parseFloat(getComputedStyle(button).borderTopLeftRadius) }
      }))
      expect(boxes.length).toBeGreaterThanOrEqual(10)
      for (const box of boxes) {
        expect(box).toMatchObject({ name: expect.any(String), width: diameter, height: diameter })
        expect(box.radius).toBeGreaterThanOrEqual(diameter / 2)
      }
    }
  } finally { await browser.close() }
}, 30000)