/** @jest-environment node */
import { readdirSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { PassThrough } from 'node:stream'
import { renderToPipeableStream } from 'react-dom/server'
import { buildNavItemHref, getNavigationMenuItems, NAVIGATION_MENU_AREA_ORDER } from '@/app/config/navigation-areas'
import { shouldUseLayout } from '@/app/config/routes'
import { workspacePreviewRoute } from '@/app/workspace-preview/routes'
import { workspaceShellContent } from '@/app/workspace-preview/shell-content'

const app = join(process.cwd(), 'app')
const pages = readdirSync(app, { recursive: true, encoding: 'utf8' })
  .filter(name => /(^|\/)page\.[jt]sx?$/.test(name))
  .map(name => '/' + dirname(name).split(sep).filter(s => !s.startsWith('(')).join('/'))
  .filter(shouldUseLayout)
const destinations = NAVIGATION_MENU_AREA_ORDER.flatMap(area => getNavigationMenuItems(area))
  .map(item => buildNavItemHref(item)).filter(shouldUseLayout)

function markup(url: string) {
  const [path, search] = url.split('?')
  return new Promise<string>((resolve, reject) => {
    const output = new PassThrough()
    let html = ''
    output.setEncoding('utf8')
    output.on('data', chunk => { html += chunk })
    output.on('end', () => resolve(html))
    output.on('error', reject)
    const stream = renderToPipeableStream(<>{workspaceShellContent(path, new URLSearchParams(search))}</>, {
      onAllReady() { stream.pipe(output) }, onError: reject,
    })
  })
}

it('discovers both workspace pages and launcher destinations', () => {
  expect(pages).toEqual(expect.arrayContaining(['/agents/[id]', '/chat', '/records/shared', '/pos/check-in']))
  expect(destinations).toEqual(expect.arrayContaining(['/dashboard?tab=traffic', '/settings?tab=team&settingsNav=hidden']))
})

it.each([...new Set([...pages, ...destinations])])('renders %s before providers without controls or private labels', async route => {
  const html = await markup(route.replace(/\[[^/]+?\]/g, 'private-test-id'))
  expect(html).toContain('animate-pulse')
  expect(html).not.toContain('private-test-id')
  expect(html).not.toMatch(/<(?:button|a|input|select|textarea|img|iframe|video|form)\b|tabindex=/i)
})

it.each([
  ['/leads?segment_id=private-test-id', 'data-workspace-skeleton="leads"'],
  ['/robots?mode=workflow&instance=private-test-id', 'data-workspace-skeleton="workflows"'],
  ['/robots?mode=imprenta', 'radial-gradient'],
  ['/dashboard?tab=sales&section=channels', 'data-loading-section="channels"'],
  ['/dashboard?tab=overview&section=activity', 'data-loading-panel="list"'],
  ['/settings?segment=team', 'data-settings-section="team-members"'],
  ['/settings?tab=tenders', 'data-portal-settings-skeleton'],
  ['/settings?tab=ads-connectors', 'data-settings-skeleton="ads-connectors"'],
  ['/agents/private-test-id/connectors', 'min-h-[72px]'],
  ['/costs?section=categories', 'data-loading-panel="table"'],
  ['/records?category=private-test-id', 'Loading records'],
  ['/pos', 'Loading point of sale'], ['/chat', 'Loading conversations'],
  ['/canvas/private-test-id', 'Loading Canvas editor'], ['/orders/private-test-id', 'h-64'],
])('uses the visual shape for %s without enabling private previews', async (url, shape) => {
  const [path, query = ''] = url.split('?')
  expect(workspacePreviewRoute(path, query)).toBeUndefined()
  const html = await markup(url)
  expect(html).toContain(shape)
  expect(html).not.toContain('private-test-id')
})

it.each(['/leads?artifact=true', '/chat?artifact=true', '/orders/one/extra', '/dashboard/unknown', '/buyer', '/shop/store', '/billing/success', '/teleprompter'])(
  'keeps the workspace shell out of %s', url => expect(markup(url)).resolves.toBe(''),
)