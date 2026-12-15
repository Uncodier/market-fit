/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium, webkit } from 'playwright'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import tailwindConfig from '@/tailwind.config'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'
import { getSettingsNavigationItems } from '@/app/settings/settings-navigation'
import { SettingsWorkspaceLayout } from '@/app/settings/settings-workspace-layout'
import { AttendanceGate } from '@/app/attendance/components/attendance-workspace'
import { SectionCard } from '@/app/components/ui/section-card'

jest.mock('@/app/attendance/components/use-attendance-access', () => ({
  useAttendanceAccess: () => ({ state: 'loading' }),
}))

jest.mock('@/app/context/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key: string) => ({ 'layout.sidebar.settings': 'Settings', onThisPage: 'On this page' })[key] ?? key }),
}))

const markup = renderToStaticMarkup(<div data-workspace-chrome="breadcrumbs">
  <div aria-hidden className="h-[var(--topbar-height)]" />
  <div id="workspace-host">
    <SettingsWorkspaceLayout sidebar={{ items: getSettingsNavigationItems(key => key, true, true, true), activeSegment: 'company', loading: false, onSelect: () => {} }}>
      <SettingsContentLayout sections={[{ id: 'company-profile', title: 'Company profile' }]}>
        <SectionCard id="company-profile" style={{ minHeight: 1300 }}>Company profile content</SectionCard>
      </SettingsContentLayout>
    </SettingsWorkspaceLayout>
  </div>
</div>)

const attendanceMarkup = renderToStaticMarkup(<div data-attendance-fixture className="min-h-64 bg-background">
  <AttendanceGate view="settings" renderDemo={() => null}>{() => null}</AttendanceGate>
</div>)

it.each([{ name: 'Chromium', engine: chromium, htmlClass: '' }, { name: 'WebKit', engine: webkit, htmlClass: 'safari dark' }])(
  'keeps responsive Settings navigation and uses the same surfaces for Attendance ($name)',
  async ({ engine, htmlClass }) => {
    const { css } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup + attendanceMarkup, extension: 'html' }] })])
      .process(readFileSync('app/globals.css', 'utf8'), { from: undefined })
    // Jest uses the CSS module's original class names in the rendered markup.
    const layoutCss = ['settings-workspace-layout', 'settings-content-layout']
      .map(name => readFileSync(`app/settings/${name}.module.css`, 'utf8')).join('\n')
      .replace(/:global\(([^)]+)\)/g, '$1')
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 480 }, offline: true })
      await page.setContent(`<!doctype html><html lang="en" class="${htmlClass}"><body>${markup}${attendanceMarkup}</body></html>`)
      await page.addStyleTag({ content: `${css}\n${readFileSync('app/safari-fix.css', 'utf8')}\n${readFileSync('app/styles/dark-theme.css', 'utf8')}\n${layoutCss}` })
      const sidebar = page.locator('[data-settings-sidebar]')
      const content = page.locator('[data-settings-content]')
      const formColumn = content.locator('[data-settings-form-column]')
      const trigger = page.getByRole('button', { name: 'Settings: settings.tabs.company', exact: true })
      const quickNav = page.getByRole('navigation', { name: 'On this page' })
      const compactIndex = page.getByRole('button', { name: 'On this page', exact: true })
      expect(await sidebar.isVisible()).toBe(true)
      expect(await trigger.isVisible()).toBe(false)
      expect(await sidebar.locator('img[src*="/company."]').count()).toBe(1)
      const rows = sidebar.getByRole('button')
      const firstRow = (await rows.nth(0).boundingBox())!
      const secondRow = (await rows.nth(1).boundingBox())!
      expect(secondRow.y - firstRow.y - firstRow.height).toBeGreaterThanOrEqual(8)
      for (const row of [rows.first(), sidebar.locator('[aria-current="page"]')]) {
        expect(await row.evaluate(el => {
          const { fontSize, fontWeight } = getComputedStyle(el)
          return { fontSize, fontWeight }
        })).toEqual({ fontSize: '11.3px', fontWeight: '400' })
      }
      const sidebarBox = (await sidebar.boundingBox())!
      expect((await content.boundingBox())!.x).toBeGreaterThanOrEqual(sidebarBox.x + sidebarBox.width)
      expect(await sidebar.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
      await sidebar.evaluate(el => { el.scrollTop = el.scrollHeight })
      expect(await sidebar.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
      await page.evaluate(() => window.scrollTo(0, 360))
      expect((await sidebar.boundingBox())!.y).toBeCloseTo(105)
      expect(await quickNav.isVisible()).toBe(true)
      expect((await quickNav.boundingBox())!.y).toBeGreaterThan(105)
      expect((await quickNav.boundingBox())!.y).toBeLessThan(220)
      expect((await quickNav.boundingBox())!.x).toBeGreaterThan((await formColumn.boundingBox())!.x)
      expect(await compactIndex.isVisible()).toBe(false)
      expect(await page.locator('#company-profile').evaluate(el => getComputedStyle(el).scrollMarginTop)).toBe('121px')

      await page.locator('#workspace-host').evaluate(el => { el.style.width = '800px' })
      expect(await sidebar.isVisible()).toBe(true)
      expect(await quickNav.isVisible()).toBe(true)
      expect(await compactIndex.isVisible()).toBe(false)
      const formPadding = await formColumn.evaluate(el => parseFloat(getComputedStyle(el).paddingInlineStart))
      expect(formPadding).toBeCloseTo(23.04)

      await page.locator('#workspace-host').evaluate(el => { el.style.width = '685px' })
      await page.evaluate(() => window.scrollTo(0, 0))
      expect(await sidebar.isVisible()).toBe(false)
      expect(await trigger.isVisible()).toBe(true)
      expect(await quickNav.isVisible()).toBe(true)
      expect(await compactIndex.isVisible()).toBe(false)

      await page.setViewportSize({ width: 768, height: 720 })
      await page.locator('#workspace-host').evaluate(el => { el.style.width = '512px' })
      expect(await quickNav.isVisible()).toBe(true)
      expect(await compactIndex.isVisible()).toBe(false)
      const column = (await formColumn.boundingBox())!
      expect((await quickNav.boundingBox())!.x).toBeGreaterThan(column.x + column.width)

      await page.setViewportSize({ width: 767, height: 720 })
      expect(await quickNav.isVisible()).toBe(false)
      expect(await compactIndex.isVisible()).toBe(true)

      await page.setViewportSize({ width: 390, height: 720 })
      await page.locator('#workspace-host').evaluate(el => { el.style.width = '' })
      expect(await trigger.isVisible()).toBe(true)
      expect(await compactIndex.isVisible()).toBe(true)
      expect(await quickNav.isVisible()).toBe(false)
      expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await page.evaluate(() => window.scrollTo(0, 240))
      expect((await trigger.boundingBox())!.y).toBeLessThan(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

      const background = (selector: string) => page.locator(selector).first().evaluate(el => getComputedStyle(el).backgroundColor)
      const canvas = await background('[data-attendance-fixture]')
      const card = await background('#company-profile')
      expect(await background('[data-attendance-fixture] > div')).toBe(canvas)
      expect(await background('[data-settings-content] .panel')).toBe(canvas)
      expect(await background('[data-attendance-fixture] .bg-card')).toBe(card)
      if (htmlClass.includes('dark')) {
        expect(card).not.toBe(canvas)
        expect(await background('[data-attendance-fixture] .animate-pulse')).not.toBe(card)
      }
    } finally {
      await browser.close()
    }
  }, 20_000,
)