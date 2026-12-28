import { isOwnershipInvitationPath } from '@/lib/sites/ownership-invitation-path'

/** Default landing for authenticated users leaving the sign-in page on app. */
export const DEFAULT_POST_AUTH_PATH = '/projects'

/** Default landing for authenticated users on www (commerce, not workspace). */
export const WWW_POST_AUTH_PATH = '/buyer'

const WWW_HOSTS = new Set(['makinari.com', 'www.makinari.com'])
const APP_HOSTS = new Set(['app.makinari.com'])

type HeaderReader = { get(name: string): string | null }

const SHOP_AUTH_PATH_PREFIXES = ['/shop', '/marketplace', '/buyer', '/home', '/tenders', '/jobs', '/cart'] as const
const TEAM_INVITATION_PATH = '/auth/team-invitation'
const INVITATION_FIELDS = ['invitationType', 'siteId', 'siteName', 'role', 'name', 'position', 'email', 'inviterName', 'type'] as const

/** Navigation context only. Acceptance checks the pending membership on the server. */
export function teamInvitationPath(params: Pick<URLSearchParams, 'get'>): string {
  const fields = new URLSearchParams()
  for (const key of INVITATION_FIELDS) {
    const value = params.get(key)
    if (value !== null) fields.set(key, value)
  }
  return `${TEAM_INVITATION_PATH}?${fields}`
}

/** The invitation processor is a one-time explicit destination, never a history fallback. */
function explicitReturnPath(path?: string | null): string | null {
  if (typeof path === 'string' && path.startsWith(`${TEAM_INVITATION_PATH}?`)) {
    const query = path.slice(TEAM_INVITATION_PATH.length + 1).split('#', 1)[0]
    const params = new URLSearchParams(query)
    return params.get('siteId') ? teamInvitationPath(params) : null
  }
  return isSafeInternalPath(path) ? path : null
}

/**
 * Accept only same-origin relative paths that are not auth flows
 * (prevents open redirects and auth loops).
 */
export function isSafeInternalPath(path: string | null | undefined): path is `/${string}` {
  if (!path || typeof path !== 'string') return false
  if (!path.startsWith('/')) return false
  if (path.includes('\\') || Array.from(path).some(char => char.charCodeAt(0) < 32)) return false
  if (path.startsWith('//')) return false
  if (path.startsWith('/auth')) return isOwnershipInvitationPath(path)
  if (path.startsWith('/create-site')) return false
  try {
    // Check the destination the browser will navigate to, including dot-segment normalization.
    const base = 'https://return.invalid'
    const { origin, pathname } = new URL(path, base)
    return origin === base && !pathname.startsWith('//') && pathname !== '/' &&
      !pathname.startsWith('/auth') && !pathname.startsWith('/create-site')
  } catch { return false }
}

export function isWwwCommerceHost(hostname?: string | null): boolean {
  if (hostname) return WWW_HOSTS.has(hostname)
  if (typeof window === 'undefined') return false
  return WWW_HOSTS.has(window.location.hostname)
}

function hostnameFromUrlLike(value: string | null | undefined): string | null {
  if (!value || value === 'null') return null
  try {
    return new URL(value).hostname
  } catch {
    return null
  }
}

function hostnameFromHostHeader(value: string | null | undefined): string | null {
  if (!value) return null
  return value.split(',')[0]?.trim().split(':')[0] || null
}

/**
 * Prefer www when Origin/Referer/forwarded-host disagree with the app rewrite host.
 */
export function hostnameFromRequestHeaders(headers: HeaderReader): string | null {
  const candidates = [
    hostnameFromUrlLike(headers.get('origin')),
    hostnameFromUrlLike(headers.get('referer')),
    hostnameFromHostHeader(headers.get('x-forwarded-host')),
    hostnameFromHostHeader(headers.get('host')),
  ].filter((value): value is string => Boolean(value))

  const wwwHost = candidates.find((host) => WWW_HOSTS.has(host))
  if (wwwHost) return wwwHost
  return candidates[0] ?? null
}

/**
 * Confirm/reset links send `returnTo`, `redirect_to`, or `next`.
 * Absolute same-app URLs are reduced to path+query.
 */
export function authReturnToFromSearchParams(params: {
  get(name: string): string | null
}): string | null {
  const raw =
    params.get('returnTo') || params.get('redirect_to') || params.get('next')
  if (!raw) return null

  const direct = explicitReturnPath(raw)
  if (direct) return direct

  try {
    const url = raw.startsWith('http') ? new URL(raw) : null
    if (!url) return null
    const host = url.hostname
    const currentOrigin = typeof window !== 'undefined' && url.origin === window.location.origin
    const sameApp =
      currentOrigin || WWW_HOSTS.has(host) ||
      APP_HOSTS.has(host) ||
      host.endsWith('.makinari.com') ||
      host === 'localhost' ||
      host.endsWith('.localhost')
    if (!sameApp) return null
    return explicitReturnPath(url.searchParams.get('returnTo')) ?? explicitReturnPath(`${url.pathname}${url.search}`)
  } catch {
    return null
  }
}

/** Set-password uses the same explicit destination policy as sign-in. */
export function resolveSetPasswordRedirect(
  params: { get(name: string): string | null },
  hostname?: string | null
): string {
  return resolvePostAuthRedirect(authReturnToFromSearchParams(params) ?? params.get('redirect_to'), hostname)
}

/** Workspace on app, buyer portal on www. */
export function defaultPostAuthPath(hostname?: string | null): string {
  return isWwwCommerceHost(hostname) ? WWW_POST_AUTH_PATH : DEFAULT_POST_AUTH_PATH
}

/**
 * Shop/buyer login copy when returnTo points at a storefront, marketplace,
 * buyer portal, or cart. Marketing and workspace entry stay on product copy.
 */
export function isShopAuthContext(returnTo?: string | null): boolean {
  if (!isSafeInternalPath(returnTo)) return false
  const path = returnTo.split('?')[0].split('#')[0]
  return SHOP_AUTH_PATH_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  )
}

/** Prefer returnTo, otherwise fall back to host-aware default. */
export function resolvePostAuthRedirect(
  returnTo?: string | null,
  hostname?: string | null
): string {
  return explicitReturnPath(returnTo) ?? defaultPostAuthPath(hostname)
}

/**
 * Client-only: returnTo → last navigation history entry → host default.
 */
export function resolveAuthenticatedSignInRedirect(
  returnTo?: string | null,
  hostname?: string | null
): string {
  const explicit = explicitReturnPath(returnTo)
  if (explicit) return explicit

  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('navigationHistory')
      if (stored) {
        const history = JSON.parse(stored) as { items?: Array<{ path?: string }> }
        const items = history?.items
        if (Array.isArray(items)) {
          for (let i = items.length - 1; i >= 0; i--) {
            const path = items[i]?.path
            if (isSafeInternalPath(path)) return path
          }
        }
      }
    } catch {
      // ignore malformed history
    }
  }

  return defaultPostAuthPath(hostname)
}
