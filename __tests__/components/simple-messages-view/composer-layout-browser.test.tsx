/** @jest-environment node */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { webkit } from 'playwright'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import loadConfig from 'tailwindcss/loadConfig'
import { RobotsComposer } from '@/app/components/simple-messages-view/components/RobotsComposer'
import { ComposerAttachment } from '@/app/components/simple-messages-view/components/ComposerAttachment'
import { SkillSelector } from '@/app/components/simple-messages-view/components/SkillSelector'
import { ComposerSendButton } from '@/app/components/simple-messages-view/components/ComposerControls'
import { ActivitySelector } from '@/app/components/simple-messages-view/components/ActivitySelector'
import { DictationButton } from '@/app/components/ui/dictation-button'
import { InstanceContextUsage } from '@/app/components/simple-messages-view/components/InstanceContextUsage'
import { EffortSelector, ComposerOptions } from '@/app/components/simple-messages-view/components/ComposerOptions'

jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))

const root = resolve(__dirname, '../../..')

it('keeps context usage in the top right, clear of text and the bottom toolbar in WebKit', async () => {
  const variants = [
    { id: 'new-chat', empty: true, width: 800, inset: 18 },
    { id: 'existing-chat', width: 800, inset: 15 },
    { id: 'mobile', width: 280, inset: 15 },
    { id: 'embedded', compact: true, width: 280, inset: 8 },
  ]
  const composers = renderToStaticMarkup(<div className="chat-input-container">
    {variants.map(({ id, empty, compact, width }) => <section key={id} id={id} className="composer" style={{ width }}>
      <RobotsComposer empty={empty} compact={compact} onSend={() => {}}
        topRight={!compact && <InstanceContextUsage siteId="site" instanceId="instance" />}
        actions={<>
          {compact && <ComposerOptions compact count={0} summary="">{null}</ComposerOptions>}
          <DictationButton textareaRef={{ current: null }} />
          <ComposerSendButton disabled={false} />
        </>}>
        {!compact && <div className="tools mr-auto flex items-center gap-2">
          <ActivitySelector selectedActivity="ask" onActivityChange={() => {}} />
          <EffortSelector disabled={false} effort={{ value: 'high', commit: jest.fn(), reportSupport: jest.fn(), savePlaceholder: jest.fn() }} />
          <ComposerOptions count={0} summary="">{null}</ComposerOptions>
        </div>}
      </RobotsComposer>
    </section>)}
  </div>)
  // Popover content is portaled outside the chat input container.
  const menu = renderToStaticMarkup(
    <div role="dialog" className="options grid w-72 gap-1 p-2">
      <SkillSelector siteId="site" menuLabel="Skills" value={{ skill_mode: 'auto', skill_slugs: [] }} onChange={() => {}} />
      <ComposerAttachment menuLabel="Attach file" onFiles={() => {}} />
    </div>
  )
  const markup = composers + menu
  const css = await postcss([tailwindcss({
    ...loadConfig(resolve(root, 'tailwind.config.js')),
    content: [{ raw: markup, extension: 'html' }],
  })]).process(readFileSync(resolve(root, 'app/globals.css'), 'utf8'), { from: undefined })
  const safariCss = readFileSync(resolve(root, 'app/safari-fix.css'), 'utf8')
  const mobileCss = readFileSync(resolve(root, 'app/styles/mobile-primary-buttons.css'), 'utf8')
  const toolbarCss = readFileSync(resolve(root, 'app/components/simple-messages-view/components/composer-toolbar.module.css'), 'utf8')

  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ offline: true })
    await page.setContent(`<!doctype html><html class="safari"><head><style>${css.css}\n${safariCss}\n${mobileCss}\n${toolbarCss}</style></head><body>${markup}</body></html>`)
    const sendAppearance = (id: string) => page.locator(`#${id}`).getByRole('button', { name: 'Send' }).evaluate(button => {
      const { width, height } = button.getBoundingClientRect()
      const style = getComputedStyle(button)
      const ring = getComputedStyle(button.parentElement!, '::before')
      return { width, height, background: style.backgroundImage, shadow: style.boxShadow, ring: ring.display }
    })
    const desktopSend = await sendAppearance('existing-chat')
    expect(desktopSend.width).toBeCloseTo(35.1, 1)
    expect(desktopSend.ring).not.toBe('none')
    for (const { id, inset } of variants) {
      await page.setViewportSize({ width: ['embedded', 'mobile'].includes(id) ? 360 : 1280, height: 720 })
      expect(await sendAppearance(id)).toEqual(desktopSend)
      const composer = page.locator(`#${id}`)
      expect(await composer.locator('input[type=file]').isVisible()).toBe(false)
      const attachment = await composer.getByRole('button', { name: 'More options' }).boundingBox()
      const field = await composer.getByRole('textbox').boundingBox()
      const send = await composer.getByRole('button', { name: 'Send' }).boundingBox()
      const mic = await composer.getByRole('button', { name: 'Dictate a request' }).boundingBox()
      if (!field || !send || !attachment || !mic) throw new Error(`Missing visible controls in ${id}`)
      expect(attachment.x).toBeGreaterThan(field.x)
      expect(mic.x + mic.width).toBeLessThan(send.x)
      expect(attachment.x + attachment.width).toBeLessThan(mic.x)
      if (id !== 'embedded') {
        const usage = await composer.getByRole('button', { name: /^Instance context:/ }).boundingBox()
        const brain = await composer.getByRole('button', { name: 'Reasoning effort: 3 · GPT-6.2 Sol · High' }).boundingBox()
        const activity = await composer.getByRole('button', { name: 'Ask' }).boundingBox()
        if (!brain || !activity || !usage) throw new Error(`Missing Ask toolbar in ${id}`)
        expect(activity.x + activity.width).toBeLessThanOrEqual(brain.x)
        expect(brain.x + brain.width).toBeLessThanOrEqual(attachment.x)
        expect(usage.y - field.y).toBeCloseTo(inset)
        expect(field.x + field.width - usage.x - usage.width).toBeCloseTo(inset)
        expect(usage.y + usage.height).toBeLessThan(send.y)
        const padding = await composer.getByRole('textbox').evaluate(input => parseFloat(getComputedStyle(input).paddingRight))
        expect(field.x + field.width - padding).toBeLessThan(usage.x)
        // Exercise the expanded styles against the same rendered toolbar, without a portal.
        const control = composer.locator('[data-brain]')
        await control.evaluate(element => {
          element.setAttribute('data-open', 'true')
          element.querySelector<HTMLElement>('[data-brain-body]')!.hidden = false
          element.getBoundingClientRect()
        })
        await control.evaluate(async element => {
          await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished))
        })
        const expanded = await control.boundingBox()
        const track = await control.locator('[data-radix-slider-track]').boundingBox()
        const afterSend = await composer.getByRole('button', { name: 'Send' }).boundingBox()
        if (!expanded || !track || !afterSend) throw new Error(`Brain did not expand in ${id}`)
        expect(expanded.x).toBeGreaterThanOrEqual(field.x)
        expect(expanded.x + expanded.width).toBeLessThan(afterSend.x)
        expect(track.width).toBeGreaterThan(90)
        expect(afterSend).toEqual(send)
        expect(Math.abs(track.y + track.height / 2 - expanded.y - expanded.height / 2)).toBeLessThan(1)
        expect(await control.locator('button').count()).toBe(1)
        expect(await control.locator('[data-brain-value] strong').textContent()).toBe('High')
        expect(await control.locator('[data-brain-value]').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      }
      expect(attachment.y + attachment.height).toBeLessThan(field.y + field.height)
      // WebKit rounds fractional button sizes and flex centering to subpixels.
      expect(Math.abs(field.x + field.width - send.x - send.width - inset)).toBeLessThan(1)
      expect(Math.abs(field.y + field.height - send.y - send.height - inset)).toBeLessThan(1)
    }
    const rows = await page.locator('.options [data-composer-tool]').evaluateAll(buttons => buttons.map(button => {
      const rect = button.getBoundingClientRect()
      return { width: rect.width, height: rect.height, background: getComputedStyle(button).backgroundColor,
        iconOffset: button.querySelector('svg')!.getBoundingClientRect().left - rect.left }
    }))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toEqual(rows[1])
    expect(rows[0].iconOffset).toBeCloseTo(12)
  } finally {
    await browser.close()
  }
}, 20_000)