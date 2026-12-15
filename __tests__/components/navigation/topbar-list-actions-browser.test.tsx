/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium, webkit } from 'playwright'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import config from '@/tailwind.config'
import { Button } from '@/app/components/ui/button'
import { Plus } from '@/app/components/ui/icons'

const markup = renderToStaticMarkup(<header data-topbar>
  <div data-topbar-action-group className="flex justify-end">
    <span hidden><span data-topbar-list-state="populated" /></span>
    <Button tabIndex={0} className="!w-9 !h-9 sm:!w-auto md:!min-w-[200px] !p-0 sm:!px-4">
      <Plus className="size-4 shrink-0" /><span className="hidden sm:inline ml-2">Create record</span>
    </Button>
  </div>
</header>)
const styles = (name: string) => readFileSync(`app/${name}.css`, 'utf8')
let css: string
beforeAll(async () => {
  const globals = await postcss([tailwindcss({ ...config, content: [{ raw: markup, extension: 'html' }] })])
    .process(styles('globals'), { from: undefined })
  css = globals.css + styles('safari-fix') + styles('styles/mobile-primary-buttons') + styles('styles/topbar-list-actions')
})

describe.each([chromium, webkit])('topbar list action sizing', engine => {
  it('stages label opacity and recovers from a reversed hover', async () => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1024, height: 600 }, reducedMotion: 'no-preference' })
      await page.setContent(`<!doctype html><style>${css}</style>${markup}`)
      const action = page.getByRole('button', { name: 'Create record' })
      const label = action.getByText('Create record')
      const opacity = () => label.evaluate(el => Number(getComputedStyle(el).opacity))
      const icon = action.locator('svg')
      const initial = (await icon.boundingBox())!
      const checkAnchor = async () => {
        const samples = await icon.evaluate(async el => {
          const frames = []
          for (let i = 0; i < 6; i++) {
            await new Promise(requestAnimationFrame)
            const { x, y } = el.getBoundingClientRect()
            frames.push({ x, y })
          }
          return frames
        })
        for (const { x, y } of samples) {
          expect(Math.abs(x - initial.x)).toBeLessThan(0.6)
          expect(Math.abs(y - initial.y)).toBeLessThan(0.6)
        }
      }
      const settle = () => action.evaluate(async el => {
        el.getBoundingClientRect()
        await Promise.allSettled(el.getAnimations({ subtree: true }).map(animation => animation.finished))
      })
      expect(await opacity()).toBe(0)
      await action.hover()
      await checkAnchor()
      expect(await label.evaluate(el => parseFloat(getComputedStyle(el).transitionDelay))).toBeGreaterThan(0)
      await page.mouse.move(0, 400)
      await action.hover()
      await settle()
      expect(await opacity()).toBe(1)
      const textBox = (await label.boundingBox())!
      expect(textBox.x + textBox.width).toBeLessThan(initial.x)
      await checkAnchor()
      expect((await action.boundingBox())?.width).toBeGreaterThan(60)
      await page.mouse.move(0, 400)
      await checkAnchor()
      expect(await label.evaluate(el => parseFloat(getComputedStyle(el).transitionDelay))).toBe(0)
      await settle()
      expect(await opacity()).toBe(0)
      expect((await action.boundingBox())?.width).toBeCloseTo(36, 1)
    } finally { await browser.close() }
  })

  it.each([390, 1024])('expands empty actions and preserves a named compact action at %ipx', async width => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width, height: 600 }, hasTouch: width < 768, reducedMotion: 'reduce' })
      await page.setContent(`<!doctype html><html class="${engine === webkit ? 'safari' : ''}"><style>${css}</style><body>${markup}</body></html>`)
      const action = page.getByRole('button', { name: 'Create record' })
      const label = action.getByText('Create record')
      const size = width < 768 ? 48 : 36
      expect((await action.boundingBox())?.width).toBeCloseTo(size, 1)
      expect((await label.boundingBox())?.width ?? 0).toBe(0)
      if (width >= 768) {
        await action.hover()
        expect((await label.boundingBox())?.width).toBeGreaterThan(30)
        expect((await action.boundingBox())?.height).toBeCloseTo(size, 1)
        await page.mouse.move(0, 400)
        expect((await action.boundingBox())?.width).toBeCloseTo(size, 1)
        await page.keyboard.press('Tab')
        expect(await action.evaluate(el => el.matches(':focus-visible'))).toBe(true)
        expect((await label.boundingBox())?.width).toBeGreaterThan(30)
        await action.evaluate(el => el.blur())
      }
      await page.locator('[data-topbar-list-state]').evaluate(el => el.setAttribute('data-topbar-list-state', 'empty'))
      expect((await label.boundingBox())?.width).toBeGreaterThan(30)
      expect((await action.boundingBox())?.height).toBeCloseTo(size, 1)
    } finally { await browser.close() }
  }, 30_000)
})