/** @jest-environment node */
import { existsSync, readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium, webkit, type Browser, type BrowserType } from 'playwright'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import config from '@/tailwind.config'
import { OutstandingInvoices } from '@/app/components/billing/outstanding-invoices'
import { PaymentHistory } from '@/app/components/billing/payment-history'
import { billingInvoiceMessages } from '@/app/context/locales/billing/invoice'
import es from '@/app/context/locales/es.json'

const mockMessages: Record<string, string> = { ...es, ...billingInvoiceMessages.es }
jest.mock('@/app/context/LocalizationContext', () => ({
  useLocalization: () => ({ locale: 'es', t: (key: string) => mockMessages[key] }),
}))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: () => null }))
jest.mock('@/app/components/billing/use-billing-payments', () => ({
  useBillingPayments: (view: string) => {
    const invoice = { id: 'one', transaction_type: 'subscription', amount: 99, status: 'failed', created_at: '2026-12-24T12:00:00Z' }
    const purchase = { ...invoice, id: 'two', amount: 0, transaction_type: 'credit_purchase', credits: 515, status: 'completed' }
    return {
      siteId: 'site', scope: 'owner', payments: view === 'history' ? [invoice, purchase] : [invoice],
      canPayInvoice: (payment: typeof invoice) => payment.status === 'failed',
    }
  },
}))

for (const engine of [chromium, webkit]) {
  const suite = existsSync(engine.executablePath()) ? describe : describe.skip
  suite(`Spanish billing invoice layout in ${engine.name()}`, () => testInvoiceLayout(engine))
}

function testInvoiceLayout(engine: BrowserType) {
  let browser: Browser
  let html: string
  beforeAll(async () => {
    const content = ['billing/payment-summary', 'billing/payment-history', 'billing/invoice-pay-button',
      'billing/outstanding-invoices', 'ui/section-card-frame', 'ui/button', 'ui/badge'].map(path => ({
      raw: readFileSync(`app/components/${path}.tsx`, 'utf8'), extension: 'tsx',
    }))
    const { css } = await postcss([tailwindcss({ ...config, content })]).process(
      readFileSync('app/globals.css', 'utf8'), { from: undefined },
    )
    const markup = renderToStaticMarkup(<main style={{ padding: 16 }}><OutstandingInvoices /><PaymentHistory /></main>)
    html = `<!doctype html><html lang="es"><style>${css}</style>${markup}</html>`
    browser = await engine.launch()
  }, 15_000)
  afterAll(async () => { await browser?.close() })

  it.each([320, 390, 896])('keeps actions visible and below the history details at %i px', async width => {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    try {
      await page.setContent(html)
      expect(await page.getByRole('heading', { name: 'Ponte al día' }).isVisible()).toBe(true)
      expect(await page.getByText('24 de diciembre de 2026').count()).toBe(3)
      const actions = page.getByRole('button', { name: 'Pagar ahora' })
      expect(await actions.count()).toBe(2)
      expect(await page.getByRole('button', { name: 'Descargar factura' }).count()).toBe(2)
      expect(await page.locator('li, button').evaluateAll(elements => elements.flatMap(el => {
        const rect = el.getBoundingClientRect()
        const card = el.closest('.bg-card')!.getBoundingClientRect()
        if (rect.width > 0 && rect.left >= card.left && rect.right <= card.right && el.scrollWidth <= el.clientWidth + 1) return []
        return [{ text: el.textContent, left: rect.left, right: rect.right, content: el.scrollWidth, width: el.clientWidth }]
      }))).toEqual([])
      const date = await page.locator('#payment-history time').first().boundingBox()
      const pay = await actions.last().boundingBox()
      expect(pay!.y).toBeGreaterThan(date!.y + date!.height)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    } finally { await page.close() }
  }, 15_000)
}