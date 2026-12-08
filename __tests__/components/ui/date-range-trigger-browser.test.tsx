/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium, webkit } from 'playwright'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import config from '@/tailwind.config'
import { ListToolbar } from '@/app/components/ui/list-toolbar'
import { ToolbarDateRangePicker } from '@/app/components/ui/toolbar-date-range-picker'

jest.mock('@/app/hooks/use-mobile-view', () => ({ useIsMobile: () => false }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ locale: 'en', t: () => 'Select date range' }) }))

function toolbar(hasRange: boolean) {
  return renderToStaticMarkup(<header data-toolbar-font><ListToolbar controls={<ToolbarDateRangePicker clearLabel="Clear" onClear={() => {}}
    initialStartDate={hasRange ? new Date(2026, 7, 20) : undefined} initialEndDate={hasRange ? new Date(2026, 8, 19) : undefined} />} /></header>)
}
let css: string
beforeAll(async () => {
  const base = await postcss([tailwindcss({ ...config, content: [{ raw: toolbar(true), extension: 'html' }] })])
    .process(readFileSync('app/globals.css', 'utf8'), { from: undefined })
  css = base.css + readFileSync('app/safari-fix.css', 'utf8') + readFileSync('app/styles/toolbar-date-range.css', 'utf8')
})

describe.each([chromium, webkit])('toolbar date button', engine => {
  it.each([true, false])('slides and fades the actual text on hover and leave (range: %s)', async hasRange => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ reducedMotion: 'no-preference' })
      await page.setContent(`<!doctype html><html class="${engine === webkit ? 'safari' : ''}"><style>${css}</style><body>${toolbar(hasRange)}</body></html>`)
      const button = page.getByRole('button', { name: 'Select date range' })
      const sampleAt = (ms: number) => button.evaluate((el, time) => {
        el.getBoundingClientRect()
        for (const animation of el.getAnimations({ subtree: true })) {
          animation.pause()
          animation.currentTime = time
        }
        const text = getComputedStyle(el.querySelector('[data-date-range-label] > span')!)
        return {
          width: el.getBoundingClientRect().width,
          opacity: Number(text.opacity),
          offset: new DOMMatrixReadOnly(text.transform).m41,
          iconX: el.querySelector('svg')!.getBoundingClientRect().x,
        }
      }, ms)
      const closed = await sampleAt(0)
      await button.hover()
      const opening = await sampleAt(120)
      const open = await sampleAt(400)
      // Finish the opening transitions before triggering the reverse transition.
      await button.evaluate(el => el.getAnimations({ subtree: true }).forEach(animation => animation.finish()))
      await page.mouse.move(0, 400)
      const closing = await sampleAt(110)
      for (const frame of [opening, closing]) {
        expect(frame.width).toBeGreaterThan(closed.width + 1)
        expect(frame.width).toBeLessThan(open.width - 1)
        expect(frame.opacity).toBeGreaterThan(0)
        expect(frame.opacity).toBeLessThan(1)
        expect(frame.offset).toBeGreaterThan(open.offset)
        expect(frame.offset).toBeLessThan(closed.offset)
        expect(frame.iconX).toBeCloseTo(closed.iconX, 1)
      }
      expect((await sampleAt(400)).width).toBeCloseTo(closed.width, 1)
    } finally { await browser.close() }
  })

  it.each([true, false])('reveals dates to the left without moving the calendar or clear button (range: %s)', async hasRange => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ reducedMotion: 'reduce' })
      await page.setContent(`<!doctype html><html class="${engine === webkit ? 'safari' : ''}"><style>${css}</style><body>${toolbar(hasRange)}</body></html>`)
      const button = page.getByRole('button', { name: 'Select date range' })
      const label = button.locator('[data-date-range-label]')
      const icon = button.locator('svg')
      const initial = (await icon.boundingBox())!
      const clear = page.getByRole('button', { name: 'Clear' })
      const clearX = (await clear.boundingBox())!.x
      expect((await button.boundingBox())?.width).toBeCloseTo(36)
      await button.hover()
      const box = (await label.boundingBox())!
      expect(await label.textContent()).toBe(hasRange ? 'Aug 20 - Sep 19, 2026' : 'Select date range')
      expect((await button.boundingBox())?.width).toBeGreaterThan(96)
      expect(await label.evaluate(el => getComputedStyle(el).opacity)).toBe('1')
      expect(box.width).toBeGreaterThan(60)
      expect(box.x + box.width).toBeLessThan(initial.x)
      expect((await icon.boundingBox())?.x).toBeCloseTo(initial.x, 1)
      expect((await clear.boundingBox())?.x).toBeCloseTo(clearX, 1)
      await page.mouse.move(0, 400)
      expect((await button.boundingBox())?.width).toBeCloseTo(36)
      // Radix restores focus after selection; even a focus-visible trigger should stay compact.
      await button.evaluate(el => { el.setAttribute('data-preview-dismissed', 'true'); el.focus() })
      expect((await button.boundingBox())?.width).toBeCloseTo(36)
      await page.setViewportSize({ width: 390, height: 700 })
      expect((await button.boundingBox())?.width).toBeCloseTo(40)
    } finally { await browser.close() }
  })
})
