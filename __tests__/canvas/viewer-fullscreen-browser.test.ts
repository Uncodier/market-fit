/** @jest-environment node */
import { chromium, webkit } from 'playwright'
import bundleComponents from '../../scripts/e2e/canvas-offline/bundle.cjs'
import { install, origin } from '../../scripts/e2e/canvas-offline/requests.cjs'

test('borderless Canvas toolbar expands the existing viewer and restores it on exit', async () => {
  const bundle = await bundleComponents()
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      const context = await browser.newContext({viewport:{width:1440,height:900}})
      const state = await install(context, bundle)
      const page = await context.newPage()
      page.setDefaultTimeout(8000)
      await page.goto(`${origin}/canvas/ca000001-0000-4000-8000-000000000001`)
      const button = (name:string) => page.getByRole('button', {name,exact:true})
      const enter = button('Enter fullscreen'), exit = button('Exit fullscreen')
      const stage = page.getByRole('region', {name:'Composition viewer'})
      const frame = page.locator('iframe[title="Canvas design stage"]')
      await frame.waitFor()
      const before = await stage.boundingBox()
      for (const name of ['Undo edit','Redo edit','Save now','Canvas size','Master audio','Enter fullscreen','Zoom out','Zoom in','Add asset']) {
        expect(await button(name).evaluate(el => {
          const style = getComputedStyle(el)
          return {name:el.getAttribute('aria-label'), icon:!!el.querySelector('svg'), border:style.borderWidth, shadow:style.boxShadow}
        })).toEqual({name,icon:true,border:'0px',shadow:'none'})
      }
      await button('Canvas size').click()
      await page.getByRole('dialog', {name:'Canvas size'}).waitFor()
      await page.keyboard.press('Escape')
      await button('Step forward one frame').click()
      const playhead = page.getByRole('group', {name:'Playback controls'}).locator('output')
      const time = await playhead.textContent()
      const original = await frame.elementHandle()
      await enter.click()
      await exit.waitFor()
      const viewer = page.getByRole('dialog', {name:'Fullscreen Canvas'})
      if (engine === chromium) expect(await viewer.evaluate(el => document.fullscreenElement === el)).toBe(true)
      expect((await stage.boundingBox())!.height).toBeGreaterThan(before!.height)
      expect(await playhead.textContent()).toBe(time)
      await button('Step forward one frame').click()
      expect(await playhead.textContent()).not.toBe(time)
      const fit = page.getByTitle('Fit stage to viewer'), scale = await fit.textContent()
      await button('Zoom in').click()
      expect(await fit.textContent()).not.toBe(scale)
      await fit.click()
      await exit.click()
      await enter.waitFor()
      expect(await original!.evaluate(el => el.isConnected)).toBe(true)
      await button('Close assistant').click()
      await page.evaluate(() => { Object.defineProperty(document,'fullscreenEnabled',{value:false}) })
      await page.setViewportSize({width:390,height:844})
      await enter.click()
      await exit.waitFor()
      const bounds = await viewer.boundingBox()
      expect(bounds).toMatchObject({x:0,y:0,width:390})
      expect(bounds!.height).toBeCloseTo(844, 0)
      expect((await stage.boundingBox())!.height).toBeGreaterThan(600)
      await page.keyboard.press('Escape')
      await enter.waitFor()
      expect(await enter.evaluate(el => el === document.activeElement)).toBe(true)
      expect(state.errors).toEqual([])
    } finally { await browser.close() }
  }
}, 90_000)