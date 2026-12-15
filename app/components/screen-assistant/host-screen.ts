import { getNavKeyForPath } from '@/lib/auth/screen-access'
import { getHelpNavKey, screenFaqCatalog, type HelpScreen } from './screen-faqs'

/** Descriptive only. It is safe to put these catalog labels in ordinary instance history.
 * Do not add host URLs, query values, breadcrumb titles, records, selection or permissions. */
export type HostScreenContext = Readonly<{ key: string; title: string }>

// Workspace destinations without a dedicated FAQ. Never use a path segment as its own label.
const extraRoutes = {
  '/navigation': ['apps', 'Apps'], '/admin/payouts': ['adminPayouts', 'Payout administration'],
  '/billing/success': ['billingConfirmation', 'Billing confirmation'], '/checkout': ['checkout', 'Checkout'],
  '/partner-license/select-site': ['licenseSiteSelection', 'License workspace selection'],
} as const
const extraTitles = new Map<string, string>(Object.values(extraRoutes))
const detailTitles: Record<string, string> = {
  orders: 'Order detail', requirements: 'Requirement detail', campaigns: 'Campaign detail', segments: 'Segment detail',
  content: 'Content detail', connectors: 'Connector detail', teleprompter: 'Teleprompter document',
}

function catalogKey(value: string): value is HelpScreen['key'] { return Object.hasOwn(screenFaqCatalog, value) }

/** Encode only a known screen variant not already described by helpScreen. */
export function getHostRouteKey(pathname: string, params: URLSearchParams, guide: HelpScreen | null): string | undefined {
  const path = pathname.replace(/\/+$/, '')
  if (guide) return Object.hasOwn(detailTitles, guide.key) && /^\/[^/]+\/[^/]+$/.test(path) ? `${guide.key}.detail` : undefined
  if (Object.hasOwn(extraRoutes, path)) return extraRoutes[path as keyof typeof extraRoutes][0]
  const nav = getNavKeyForPath(path, params)
  return nav && catalogKey(nav) ? nav : 'workspace'
}

export function getHostScreenNavKey(key: string | null) {
  return key === 'billingConfirmation' ? 'billing' : getHelpNavKey(key?.split('.')[0] ?? null)
}

/** Resolve again inside the iframe, without accepting free-form labels from the URL. */
export function getEmbeddedHostScreen(guideKey: string | null, routeKey?: string | null): HostScreenContext | undefined {
  if (guideKey !== null) {
    if (!catalogKey(guideKey)) return undefined
    if (!routeKey) return { key: guideKey, title: screenFaqCatalog[guideKey].title }
    if (routeKey === `${guideKey}.detail` && Object.hasOwn(detailTitles, guideKey)) return { key: routeKey, title: detailTitles[guideKey] }
    return undefined
  }
  if (!routeKey || routeKey === 'workspace') return { key: 'workspace', title: 'Workspace' }
  const title = extraTitles.get(routeKey) ?? (catalogKey(routeKey) ? screenFaqCatalog[routeKey].title : undefined)
  return title ? { key: routeKey, title } : undefined
}