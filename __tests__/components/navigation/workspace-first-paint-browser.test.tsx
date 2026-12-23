/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import tailwindConfig from '@/tailwind.config'
import { chromium, webkit, type Browser } from 'playwright'
import { usePathname, useSearchParams } from 'next/navigation'
import { AppStartupFallback } from '@/app/components/navigation/WorkspaceShellFallback'
import { WorkspaceScreenFrame } from '@/app/workspace-preview/WorkspaceScreenFrame'
import { SettingsShape } from '@/app/workspace-preview/tab-shapes'
import { ReportShape } from '@/app/workspace-preview/report-shape'
import RobotsShape from '@/app/workspace-preview/robots-shape'
import { AgentConnectorsShape } from '@/app/agents/AgentConnectorsShape'
import { SIDEBAR_PREPAINT_SCRIPT, WORKSPACE_SIDEBAR_MODE_KEY } from '@/app/components/navigation/workspace-sidebar-mode'

const css = readFileSync('app/styles/workspace-first-paint.css', 'utf8')
const origin = 'http://workspace.test'
const variants = renderToStaticMarkup(<>
  <section id="leads"><WorkspaceScreenFrame screen="leads" /></section>
  <section id="campaigns"><WorkspaceScreenFrame screen="campaigns" /></section>
  <section id="orders"><WorkspaceScreenFrame screen="orders" /></section>
  <section id="assets"><WorkspaceScreenFrame screen="assets" /></section>
  <section id="team"><SettingsShape tab="team" sidebar /></section>
  <section id="procurement"><SettingsShape tab="tenders" /></section>
  <section id="ads"><SettingsShape tab="ads-connectors" /></section>
  <section id="sales"><ReportShape tab="sales" section="channels" /></section>
  <section id="workflow"><RobotsShape mode="workflow" /></section>
  <section id="connectors"><AgentConnectorsShape /></section>
</>)
let utilities: string
beforeAll(async () => {
  utilities = (await postcss([tailwindcss({ ...tailwindConfig, content: [
    { raw: variants, extension: 'html' }, 'app/workspace-preview/*.tsx', 'app/components/ui/skeleton.tsx',
  ] })]).process('@tailwind base; @tailwind utilities;', { from: undefined })).css
}, 30000)

describe.each([chromium, webkit])('workspace first frame in $name', engine => {
  let browser: Browser
  beforeAll(async () => { browser = await engine.launch() })
  afterAll(async () => { await browser?.close() })

  it.each([360, 1280])('keeps collection, report and form geometry within the %ipx viewport', async width => {
    const page = await browser.newPage({ viewport: { width, height: 800 }, offline: true })
    try {
      await page.setContent(`<!doctype html><style>${utilities}
        :root{--workspace-header-height:64px;--topbar-height:64px}
        body>section{height:736px;min-width:0;overflow:hidden}
      </style>${variants}`)
      const geometry = await page.evaluate(() => {
        const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        const offset = (id: string, selector: string) => rect(`#${id} ${selector}`).top - rect(`#${id}`).top
        return {
          leads: offset('leads', 'table'), orders: offset('orders', '.w-72'),
          campaignColumns: getComputedStyle(document.querySelector('#campaigns [data-campaign-pending] .grid')!).gridTemplateColumns.split(' ').length,
          campaignTables: document.querySelectorAll('#campaigns table').length,
          assets: offset('assets', '.aspect-square'), sales: offset('sales', '[data-loading-panel]'),
          connectors: rect('#connectors > div').width,
          forms: ['procurement','ads'].map(id => rect(`#${id} [role=status]`).width),
          rows: document.querySelectorAll('#leads tbody tr').length,
          cards: Array.from(document.querySelectorAll('#assets .aspect-square')).filter(card =>
            card.getBoundingClientRect().top === rect('#assets .aspect-square').top).length,
          missing: Array.from(document.querySelectorAll('body>section')).filter(section =>
            !Array.from(section.querySelectorAll('.animate-pulse')).some(el => el.getBoundingClientRect().width > 0)).map(el => el.id),
        }
      })
      expect(geometry.missing).toEqual([])
      expect(geometry.rows).toBe(8)
      expect(geometry.campaignColumns).toBe(width < 768 ? 2 : 6)
      expect(geometry.campaignTables).toBe(0)
      expect(geometry.cards).toBe(width < 640 ? 1 : 4)
      expect(geometry.connectors).toBe(Math.min(880, width))
      for (const form of geometry.forms) { expect(form).toBeGreaterThan(180); expect(form).toBeLessThanOrEqual(width) }
      for (const y of [geometry.leads, geometry.orders, geometry.assets]) {
        expect(y).toBeGreaterThanOrEqual(64)
        expect(y).toBeLessThan(145)
      }
      expect(geometry.sales).toBeGreaterThan(180)
      expect(geometry.sales).toBeLessThan(700)
    } finally { await page.close() }
  })

  it.each([
    ['expanded', 1200, '/leads', 256], ['compact', 768, '/orders', 64],
    ['expanded', 767, '/leads', 0], ['hidden', 1200, '/orders', 0],
    ['invalid', 1200, '/leads', 0], ['expanded', 1200, '/robots?artifact=true', 0],
    ['expanded', 1200, '/shop/store', 0], ['blocked', 1200, '/leads', 0],
  ] as const)('restores %s at %ipx on %s without hydration', async (mode, width, path, expected) => {
    const context = await browser.newContext({ viewport: { width, height: 800 } })
    try {
      const url = new URL(path, origin)
      jest.mocked(usePathname).mockReturnValue(url.pathname)
      jest.mocked(useSearchParams).mockReturnValue(url.searchParams as ReturnType<typeof useSearchParams>)
      const markup = renderToStaticMarkup(<AppStartupFallback />)
      await context.addInitScript(({ key, mode }) => {
        if (mode === 'blocked') Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked') } })
        else localStorage.setItem(key, mode)
      }, { key: WORKSPACE_SIDEBAR_MODE_KEY, mode })
      await context.route(`${origin}/**`, route => route.fulfill({ contentType: 'text/html', body:
        `<!doctype html><style>${css}</style><script>${SIDEBAR_PREPAINT_SCRIPT}</script><body>${markup}</body>` }))
      const page = await context.newPage()
      await page.goto(url.href)
      await page.reload()
      const shell = page.locator('[data-workspace-frame]')
      if (path.startsWith('/shop')) {
        expect(await shell.count()).toBe(0)
      } else {
        expect(await shell.evaluate(el => parseFloat(getComputedStyle(el).paddingLeft))).toBe(expected)
        expect(await shell.locator('.workspace-frame-rail').evaluate(el => el.getBoundingClientRect().width)).toBe(expected)
        expect(await shell.locator('.workspace-frame-header').evaluate(el => getComputedStyle(el).display !== 'none')).toBe(!url.search)
        expect(await shell.locator('a,button,input').count()).toBe(0)
      }
    } finally { await context.close() }
  })
})