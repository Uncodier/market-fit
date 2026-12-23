/** @jest-environment node */
import { existsSync, readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import config from '@/tailwind.config'
import { CreditHistoryCard, CreditHistoryTable } from '@/app/components/billing/credit-history-layout'

jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: () => '' }) }))

const suite = existsSync(chromium.executablePath()) ? describe : describe.skip
suite('Credit history loading layout', () => {
  let browser: Browser
  let css: string
  beforeAll(async () => {
    const content = ['app/components/billing/credit-history-layout.tsx', 'app/components/ui/skeleton.tsx',
      'app/components/ui/card.tsx', 'app/components/ui/button.tsx', 'app/components/ui/badge.tsx'].map(path => ({
      raw: readFileSync(path, 'utf8'), extension: 'tsx',
    }))
    css = (await postcss([tailwindcss({ ...config, content })]).process(
      readFileSync('app/globals.css', 'utf8'), { from: undefined },
    )).css
    browser = await chromium.launch()
  }, 15_000)
  afterAll(async () => { await browser?.close() })

  it.each([390, 880])('keeps the loading and loaded columns the same width at %i px', async width => {
    const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: 'reduce' })
    try {
      const result = renderToStaticMarkup(<main>
        <CreditHistoryCard><CreditHistoryTable loadingRows={1} /></CreditHistoryCard>
        <CreditHistoryCard><CreditHistoryTable transactions={[{
          id: '1', site_id: 'site', created_at: '2026-12-23', amount: -10, transaction_type: 'usage',
          description: 'Credit usage',
        }]} formatDate={() => 'Dec 23, 2026'} getTypeLabel={() => 'Usage'} /></CreditHistoryCard>
      </main>)
      await page.setContent(`<!doctype html><style>${css}</style>${result}`)
      const columns = (index: number) => page.getByRole('table').nth(index).getByRole('columnheader')
        .evaluateAll(headers => headers.map(header => header.getBoundingClientRect().width))
      expect(await columns(0)).toEqual(await columns(1))
      const viewport = page.locator('[aria-busy="true"]')
      expect(await viewport.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(width === 390)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      expect(await page.locator('tbody[aria-hidden="true"] td div').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none')
    } finally { await page.close() }
  }, 15_000)
})