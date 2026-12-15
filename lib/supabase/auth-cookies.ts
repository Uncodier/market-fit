import { legacyStorageOrigin } from './public-origins.cjs'

/**
 * Helpers for Supabase auth cookies and refresh-token failures.
 * Cookie names are derived from the project URL (e.g. sb-db-auth-token,
 * sb-project-auth-token) and may be chunked (.0, .1).
 */

export function isSupabaseAuthCookieName(name: string): boolean {
  return name.startsWith('sb-')
}

/** Recover the configured SDK session/verifier (and the old project's chunks), not another project's login. */
export function sessionCookieNamesForRecovery(cookies: ReadonlyArray<{ name: string }>): string[] {
  const prefixes = new Set<string>()
  for (const origin of [process.env.NEXT_PUBLIC_SUPABASE_URL, legacyStorageOrigin()]) {
    if (!origin) continue
    try {
      const project = new URL(origin).hostname.split('.')[0]
      if (/^[a-z0-9-]+$/.test(project)) prefixes.add(`sb-${project}-auth-token`)
    } catch { /* No inferred cookie namespace for malformed configuration. */ }
  }
  return cookies.map(({ name }) => name).filter(name => {
    const match = /^(sb-[a-z0-9-]+-auth-token)(?:-code-verifier)?(?:\.\d+)?$/.exec(name)
    return !!match && match[0] === name && prefixes.has(match[1])
  })
}

export function isInvalidRefreshTokenError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false

  const e = error as { code?: string; message?: string; error_code?: string }
  const code = `${e.code || e.error_code || ''}`.toLowerCase()
  const message = `${e.message || ''}`.toLowerCase()

  return (
    code === 'refresh_token_not_found' ||
    code === 'refresh_token_already_used' ||
    message.includes('invalid refresh token') ||
    message.includes('refresh token not found') ||
    message.includes('refresh token already used')
  )
}

export const EXPIRED_COOKIE_OPTIONS = {
  path: '/',
  maxAge: 0,
  expires: new Date(0),
} as const
