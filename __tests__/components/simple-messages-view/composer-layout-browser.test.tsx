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
import { ComposerSendButton } from '@/app/components/simple-messages-view/components/ComposerControls'

const root = resolve(__dirname, '../../..')

it('keeps attachment and send inside the right edge of the Robots composer in WebKit', async () => {
  const variants = [
    { id: 'new-chat', empty: true, width: 800, inset: 18 },
    { id: 'existing-chat', width: 800, inset: 15 },
    { id: 'embedded', compact: true, width: 280, inset: 8 },
  ]
  const markup = renderToStaticMarkup(<div className="chat-input-container">
    {variants.map(({ id, empty, compact, width }) => <section key={id} id={id} style={{ width }}>
      <RobotsComposer empty={empty} compact={compact} onSend={() => {}} actions={<>
        <ComposerAttachment onFiles={() => {}} />
        <ComposerSendButton disabled={false} />
      </>} />
    </section>)}
  </div>)
  const css = await postcss([tailwindcss({
    ...loadConfig(resolve(root, 'tailwind.config.js')),
    content: [{ raw: markup, extension: 'html' }],
  })]).process(readFileSync(resolve(root, 'app/globals.css'), 'utf8'), { from: undefined })
  const safariCss = readFileSync(resolve(root, 'app/safari-fix.css'), 'utf8')
  const mobileCss = readFileSync(resolve(root, 'app/styles/mobile-primary-buttons.css'), 'utf8')

  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ offline: true })
    await page.setContent(`<!doctype html><html class="safari"><head><style>${css.css}\n${safariCss}\n${mobileCss}</style></head><body>${markup}</body></html>`)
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
      await page.setViewportSize({ width: id === 'embedded' ? 360 : 1280, height: 720 })
      expect(await sendAppearance(id)).toEqual(desktopSend)
      const composer = page.locator(`#${id}`)
      expect(await composer.locator('input[type=file]').isVisible()).toBe(false)
      const attachment = await composer.getByRole('button', { name: 'Attach file' }).boundingBox()
      const field = await composer.getByRole('textbox').boundingBox()
      const send = await composer.getByRole('button', { name: 'Send' }).boundingBox()
      if (!field || !send || !attachment) throw new Error(`Missing visible controls in ${id}`)
      expect(attachment.x).toBeGreaterThan(field.x)
      expect(attachment.x + attachment.width).toBeLessThan(send.x)
      expect(attachment.y + attachment.height).toBeLessThan(field.y + field.height)
      // WebKit rounds fractional button sizes and flex centering to subpixels.
      expect(Math.abs(field.x + field.width - send.x - send.width - inset)).toBeLessThan(1)
      expect(Math.abs(field.y + field.height - send.y - send.height - inset)).toBeLessThan(1)
    }
  } finally {
    await browser.close()
  }
}, 20_000)