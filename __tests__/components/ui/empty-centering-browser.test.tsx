/** @jest-environment node */

import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium, webkit } from 'playwright'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import config from '@/tailwind.config'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { EmptyCard } from '@/app/components/ui/empty-card'
import { ClipboardList } from '@/app/components/ui/icons'
import OrganizationChart from '@/app/organization-chart/page'

const mockSiteId = '00000000-0000-4000-8000-000000000001'
const mockActor = '00000000-0000-4000-8000-000000000002'

jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: mockSiteId }, requestScope: { siteId: mockSiteId, actorId: mockActor } }) }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useScreenAccess: () => ({ isReady: true, isSiteAdmin: true, canAccessNavKey: () => true }) }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ sidebarWidth: 256 }) }))
jest.mock('@/app/hr/people-actions', () => ({ readOrgDirectory: jest.fn(), readOrgDepartments: jest.fn(), readBranches: jest.fn(), changeEmployee: jest.fn() }))
jest.mock('swr', () => ({
  __esModule: true,
  SWRConfig: ({ children }: React.PropsWithChildren) => children,
  default: ([key]: string[]) => ({
    data: key === 'org-directory' ? { employees: [], managers: [], assignments: [], more: false } : [],
    mutate: jest.fn(),
  }),
}))

function renderShell(page: React.ReactNode, dock = false) {
  return renderToStaticMarkup(<LocalizationProvider preferredLocale="es">
    <div data-workspace-layout>
      <div data-workspace-chrome="breadcrumbs">
        <div aria-hidden="true" className="h-[var(--topbar-height)]" />
        {page}
      </div>
      {dock && <nav data-mobile-workspace-navigation className="fixed inset-x-0 bottom-3 h-[66px] md:hidden" />}
    </div>
  </LocalizationProvider>)
}

const employeeMarkup = renderShell(<OrganizationChart />, true)
const cardMarkup = renderShell(<div className="workspace-collection flex flex-col">
  <header className="h-16 shrink-0 sm:h-24" />
  <div className="flex flex-1 flex-col p-4"><EmptyCard fill icon={<ClipboardList />} title="No rows" description="Your records will appear here." /></div>
</div>, true)
const compactMarkup = renderToStaticMarkup(<EmptyCard icon={<ClipboardList />} title="No rows" description="Your records will appear here." />)

const compiled = postcss([tailwindcss({ ...config, content: [
  { raw: employeeMarkup + cardMarkup + compactMarkup, extension: 'html' },
] })]).process(readFileSync('app/globals.css', 'utf8'), { from: undefined })

it.each([
  { width: 1440, height: 900, engine: chromium },
  { width: 390, height: 850, engine: webkit },
])('centers the employee state between its actual toolbar and the bottom of the workspace at $width px', async ({ width, height, engine }) => {
  const { css } = await compiled
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ offline: true, viewport: { width, height } })
    await page.setContent(`<style>${css}</style>${employeeMarkup}`)
    expect(await page.getByRole('heading', { name: 'No hay empleados activos' }).isVisible()).toBe(true)
    const toolbar = (await page.locator('[data-toolbar-font]').boundingBox())!
    const dock = await page.locator('[data-mobile-workspace-navigation]').boundingBox()
    const empty = (await page.locator('[data-empty-state="fancy"] [data-empty-content]').boundingBox())!
    const expectedMiddle = (toolbar.y + toolbar.height + (dock?.y ?? height)) / 2
    expect(Math.abs(empty.y + empty.height / 2 - expectedMiddle)).toBeLessThan(2)
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height)
  } finally { await browser.close() }
})

it('fills the available height for collection cards and keeps embedded cards bounded', async () => {
  const { css } = await compiled
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 680 } })
    await page.setContent(`<style>${css}</style>${cardMarkup}`)
    const filled = (await page.locator('[data-empty-card]').boundingBox())!
    const content = (await page.locator('[data-empty-content]').boundingBox())!
    expect(filled.height).toBeGreaterThan(400)
    expect(content.y + content.height / 2).toBeCloseTo(filled.y + filled.height / 2)
    await page.setViewportSize({ width: 390, height: 320 })
    const short = page.locator('[data-empty-content]')
    expect((await short.boundingBox())!.y).toBeGreaterThan(128)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const scrolled = (await short.boundingBox())!
    const dock = (await page.locator('[data-mobile-workspace-navigation]').boundingBox())!
    expect(scrolled.y).toBeGreaterThanOrEqual(0)
    expect(scrolled.y + scrolled.height).toBeLessThan(dock.y)
    await page.setContent(`<style>${css}</style>${compactMarkup}`)
    expect((await page.locator('[data-empty-card]').boundingBox())!.height).toBeLessThan(320)
  } finally { await browser.close() }
})