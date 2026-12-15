import { buildNavItemHref, NAVIGATION_AREAS } from '@/app/config/navigation-areas'
import { getEmbeddedHostScreen, getHostRouteKey } from '@/app/components/screen-assistant/host-screen'
import { getHelpScreen } from '@/app/components/screen-assistant/screen-faqs'

function resolve(href: string) {
  const { pathname, searchParams } = new URL(href, 'https://workspace.example.test')
  const guide = getHelpScreen(pathname, searchParams)
  return getEmbeddedHostScreen(guide?.key ?? null, getHostRouteKey(pathname, searchParams, guide))
}

it('provides only a public screen key and title for every registered workspace destination', () => {
  for (const area of Object.values(NAVIGATION_AREAS)) for (const item of area.items) {
    expect(resolve(buildNavItemHref(item))).toEqual({ key: item.key, title: expect.stringMatching(/^[A-Za-z][A-Za-z0-9 -]{0,63}$/) })
  }
})

it.each([
  ['/canvas/private-document?version=8&layer=private-layer', 'canvasEditor', 'Canvas editor'],
  ['/orders/private-order?name=Personal', 'orders.detail', 'Order detail'],
  ['/orders', 'orders', 'Customer orders'], ['/settings?tab=team&member=private-member', 'team', 'Team settings'],
  ['/dashboard?tab=sales&filter=private-filter', 'reportSales', 'Sales report'],
  ['/robots?mode=workflow&instance=private-workflow', 'workflows', 'Workflows'],
  ['/records/private-record', 'recordDetail', 'Record detail'], ['/billing/success?session_id=private-session', 'billingConfirmation', 'Billing confirmation'],
  ['/partner-license/select-site?license=private-license', 'licenseSiteSelection', 'License workspace selection'],
  ['/unknown/private', 'workspace', 'Workspace'],
])('resolves %s without passing URLs, identifiers or filter values', (href, key, title) => {
  expect(resolve(href)).toEqual({ key, title })
})

it.each([['__proto__', null], ['not-a-screen', null], ['orders', 'team'], ['orders', 'private-id'],
  [null, 'orders/private-row'], [null, 'constructor']])('rejects manipulated frame keys %s / %s', (guide, origin) => {
  expect(getEmbeddedHostScreen(guide, origin)).toBeUndefined()
})