/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium, webkit } from 'playwright'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import { ImprentaNodeCardInner } from '@/app/components/agents/imprenta-panel/node-card'
import { ImprentaLiteGraphNode } from '@/app/components/agents/imprenta-panel/lite-node'
import type { ImprentaNodeCardProps } from '@/app/components/agents/imprenta-panel/card-types'
import { TooltipProvider } from '@/app/components/ui/tooltip'
import { IMPRENTA_NODE_W } from '@/app/lib/imprenta-card-geometry'

let mockCanvasEnabled = true
jest.mock('@/app/canvas/use-canvas-features', () => ({ useCanvasFeatures: () => ({ editor: mockCanvasEnabled }) }))
jest.mock('@/app/components/simple-messages-view/components/MediaParametersToolbar', () => ({ MediaParametersToolbar: () => null }))
jest.mock('@/app/components/agents/imprenta-panel/markdown', () => ({ MemoMarkdown: () => null }))

const props = {
  node: { id: 'editor', type: 'prompt', prompt: {}, result: {}, settings: {}, status: 'pending' },
  pos: { x: 0, y: 0 }, nodes: [], contexts: [], logs: [], actions: { isImprentaWorkflowActionNode: () => true },
  textParams: {}, imageParams: {}, videoParams: {}, audioParams: {},
} as unknown as ImprentaNodeCardProps

function markup(enabled: boolean) {
  mockCanvasEnabled = enabled
  return renderToStaticMarkup(<TooltipProvider>
    <ImprentaNodeCardInner {...props} />
    <ImprentaLiteGraphNode node={{ ...props.node, id: 'shell' }} pos={{ x: 0, y: 500 }} width={IMPRENTA_NODE_W}
      height={188} zoomScale={0.3} registerRef={() => {}} onMouseDown={() => {}} />
  </TooltipProvider>)
}

it.each([['Chromium', chromium], ['WebKit', webkit]] as const)(
  '%s fits all enabled modes through Publish and preserves the zoom shell footprint', async (engine, browserType) => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage()
      for (const enabled of [true, false]) {
        const html = markup(enabled)
        // Compile just the rendered component's utilities in memory, with the app theme and Safari overrides.
        const config = require('../../../tailwind.config.js')
        const css = await postcss([tailwindcss({ ...config, content: [{ raw: html, extension: 'html' }] })])
          .process(readFileSync('app/globals.css', 'utf8'), { from: undefined })
        await page.setContent(`<html class="${engine === 'WebKit' ? 'safari' : ''}"><body><main>${html}</main></body></html>`)
        await page.addStyleTag({ content: css.css + readFileSync('app/safari-fix.css', 'utf8') })
        const row = page.getByRole('group', { name: 'Card mode' })
        expect(await row.getByRole('button').allTextContents()).toEqual([
          'Text', 'Image', 'Video', 'Audio', ...(enabled ? ['Canvas'] : []), 'Audience', 'Publish',
        ])
        for (const scale of [1, 0.4]) {
          await page.locator('main').evaluate((el, zoom) => { el.style.transformOrigin = '0 0'; el.style.transform = `scale(${zoom})` }, scale)
          const rects = await row.evaluate(el => Array.from(el.querySelectorAll('button')).map(button => {
            const rect = button.getBoundingClientRect()
            const range = document.createRange(); range.selectNodeContents(button)
            const text = range.getBoundingClientRect()
            return { top: rect.top, right: rect.right, fits: text.left >= rect.left && text.right <= rect.right }
          }))
          const bounds = (await row.boundingBox())!
          expect(rects.every(r => r.top === rects[0].top && r.fits && r.right <= bounds.x + bounds.width)).toBe(true)
          for (const id of ['editor', 'shell']) {
            const box = (await page.locator(`[data-node-id="${id}"]`).boundingBox())!
            expect(box.width).toBeCloseTo(IMPRENTA_NODE_W * scale, 3)
            if (id === 'shell') expect(box.height).toBeCloseTo(188 * scale, 3)
          }
        }
      }
    } finally { await browser.close() }
  }, 30_000)