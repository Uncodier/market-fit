/** @jest-environment node */
import { NextRequest } from 'next/server'
import { middleware } from '@/app/middleware'
import { routes, shouldUseLayout, shouldUseWorkspaceProviders, shouldWrapNoLayoutContentInMain } from '@/app/config/routes'
import { isShopAuthContext, resolvePostAuthRedirect } from '@/lib/auth/post-auth-redirect'
import { isAlwaysAllowedPath } from '@/lib/auth/screen-access'
import { getWorkspaceSiteRedirect, shouldClearDemoCookieOnPath } from '@/lib/auth/workspace-site-redirect'
import { getMiddlewareUser } from '@/lib/supabase/middleware-client'

jest.mock('@/lib/supabase/middleware-client', () => ({
  copyResponseCookies: jest.fn((_source, target) => target), getMiddlewareUser: jest.fn(),
}))
jest.mock('@/lib/auth/enforce-screen-access', () => ({ resolveBlockedScreenRedirect: jest.fn() }))
jest.mock('@/lib/redis/api-admission', () => ({ enforceApiAdmission: jest.fn() }))

const origin = 'https://app.makinari.com'
const noWorkspace = { isDemoMode: false, hasValidSession: true, realSiteCount: 0, hasRealCurrentSite: false }
beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(getMiddlewareUser).mockResolvedValue({ user: null, lookupFailed: false })
})

it.each(['/jobs/studio', '/jobs/studio/writer', '/jobs/studio/writer/apply', '/jobs/studio/talent', '/jobs/studio/privacy'])(
  'allows guests and signed-in applicants without a workspace on %s', async pathname => {
    const response = await middleware(new NextRequest(origin + pathname))
    expect(response.headers.get('location')).toBeNull()
    expect(getMiddlewareUser).not.toHaveBeenCalled()
    expect(isAlwaysAllowedPath(pathname)).toBe(true)
    expect(shouldUseLayout(pathname)).toBe(false)
    expect(shouldUseWorkspaceProviders(pathname)).toBe(false)
    expect(shouldWrapNoLayoutContentInMain(pathname)).toBe(true)
    expect(shouldClearDemoCookieOnPath(pathname)).toBe(false)
    expect(getWorkspaceSiteRedirect({ pathname, ...noWorkspace })).toBeNull()
    expect(resolvePostAuthRedirect(pathname)).toBe(pathname)
    expect(isShopAuthContext(pathname)).toBe(true)
  },
)

it('allows a guest action through while preserving the demo cookie for the action guard', async () => {
  const request = new NextRequest(`${origin}/jobs/studio/talent`, {
    method: 'POST', headers: { 'next-action': 'submit', cookie: 'market_fit_demo_site_id=demo-studio' },
  })
  const response = await middleware(request)
  expect(response.headers.get('location')).toBeNull()
  expect(response.cookies.has('market_fit_demo_site_id')).toBe(false)
  expect(getMiddlewareUser).not.toHaveBeenCalled()
})

it.each(['/jobs-admin', '/hr/recruitment'])('does not open %s to guests', async pathname => {
  const response = await middleware(new NextRequest(origin + pathname))
  expect(new URL(response.headers.get('location')!).pathname).toBe('/auth')
  expect(isAlwaysAllowedPath(pathname)).toBe(false)
  expect(getWorkspaceSiteRedirect({ pathname, ...noWorkspace })).toBe('/projects')
  expect(isShopAuthContext(pathname)).toBe(false)
})

it('registers public Jobs separately from the recruiter workspace', () => {
  expect(routes).toContainEqual({ path: '/jobs', hasLayout: false })
  expect(routes).toContainEqual({ path: '/hr/recruitment', hasLayout: true })
  expect(shouldUseWorkspaceProviders('/hr/recruitment')).toBe(true)
})