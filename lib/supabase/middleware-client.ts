import { createServerClient, type SetAllCookies } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import {
  EXPIRED_COOKIE_OPTIONS,
  isInvalidRefreshTokenError,
  isSupabaseAuthCookieName,
} from '@/lib/supabase/auth-cookies'
import { createMiddlewareFetch } from '@/lib/supabase/middleware-fetch'
import { createMiddlewareDeadline, type MiddlewareDeadline } from '@/lib/supabase/middleware-deadline'
import { isTransientAuthLookupError } from './transient-auth-error'
export { isTransientAuthLookupError } from './transient-auth-error'

export type MiddlewareUserLookup = {
  user: { id: string } | null
  lookupFailed: boolean
}

export function copyResponseCookies(from: NextResponse, to: NextResponse): NextResponse {
  from.cookies.getAll().forEach((cookie) => {
    to.cookies.set(cookie)
  })
  return to
}

export function clearSupabaseCookies(request: NextRequest, response: NextResponse): void {
  for (const cookie of request.cookies.getAll()) {
    if (!isSupabaseAuthCookieName(cookie.name)) continue
    request.cookies.delete(cookie.name)
    response.cookies.set(cookie.name, '', EXPIRED_COOKIE_OPTIONS)
  }
}

export function hasSupabaseAuthCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => isSupabaseAuthCookieName(cookie.name))
}

export function createMiddlewareSupabase(
  request: NextRequest,
  response: NextResponse,
  deadline: MiddlewareDeadline
) {
  deadline.assertActive()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet: Parameters<SetAllCookies>[0]) {
          // The SDK can finish refresh/storage callbacks after our deadline.
          if (!deadline.active) return
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value)
          })
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options)
          })
        },
      },
      global: {
        fetch: createMiddlewareFetch(deadline),
      },
    }
  )
}

export async function getMiddlewareUser(
  request: NextRequest,
  response: NextResponse
): Promise<MiddlewareUserLookup> {
  if (!hasSupabaseAuthCookie(request)) {
    return { user: null, lookupFailed: false }
  }

  const deadline = createMiddlewareDeadline(request)
  try {
    const { data: { user }, error } = await deadline.wait(() => {
      const supabase = createMiddlewareSupabase(request, response, deadline)
      return supabase.auth.getUser()
    })

    if (isInvalidRefreshTokenError(error)) {
      clearSupabaseCookies(request, response)
      return { user: null, lookupFailed: false }
    }

    if (error && !user && isTransientAuthLookupError(error)) {
      console.warn('middleware auth lookup failed open', {
        status: (error as { status?: unknown }).status,
      })
      return { user: null, lookupFailed: true }
    }

    return { user: user ?? null, lookupFailed: false }
  } catch (error) {
    if (isInvalidRefreshTokenError(error)) {
      clearSupabaseCookies(request, response)
      return { user: null, lookupFailed: false }
    }
    console.warn('middleware auth lookup timed out')
    return { user: null, lookupFailed: true }
  } finally {
    deadline.dispose()
  }
}
