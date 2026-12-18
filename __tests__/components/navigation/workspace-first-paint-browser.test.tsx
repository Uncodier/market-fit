/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium, webkit, type Browser } from 'playwright'
import { usePathname, useSearchParams } from 'next/navigation'
import { AppStartupFallback } from '@/app/components/navigation/WorkspaceShellFallback'
import { SIDEBAR_PREPAINT_SCRIPT, WORKSPACE_SIDEBAR_MODE_KEY } from '@/app/components/navigation/workspace-sidebar-mode'

const css = readFileSync('app/styles/workspace-first-paint.css', 'utf8')
const origin = 'http://workspace.test'

describe.each([chromium, webkit])('workspace first frame in $name', engine => {
  let browser: Browser
  beforeAll(async () => { browser = await engine.launch() })
  afterAll(async () => { await browser?.close() })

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