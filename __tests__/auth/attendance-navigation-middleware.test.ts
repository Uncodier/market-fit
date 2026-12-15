/** @jest-environment node */
import { NextRequest } from 'next/server'
import { middleware } from '@/app/middleware'
import { getMiddlewareUser } from '@/lib/supabase/middleware-client'
import { resolveBlockedScreenRedirect } from '@/lib/auth/enforce-screen-access'

jest.mock('@/lib/supabase/middleware-client', () => ({
  copyResponseCookies: jest.fn((_source, target) => target), getMiddlewareUser: jest.fn(),
}))
jest.mock('@/lib/auth/enforce-screen-access', () => ({ resolveBlockedScreenRedirect: jest.fn() }))
jest.mock('@/lib/redis/api-admission', () => ({ enforceApiAdmission: jest.fn() }))

it.each(['open-shifts', 'corrections', 'settings'])('keeps /attendance/%s behind workspace authentication and screen gating', async slug => {
  const path = `/attendance/${slug}`
  const request = new NextRequest(`https://app.makinari.com${path}`)
  jest.mocked(getMiddlewareUser).mockResolvedValue({ user: null, lookupFailed: false })
  const response = await middleware(request)
  const target = new URL(response.headers.get('location')!)
  expect(target.pathname).toBe('/auth')
  expect(target.searchParams.get('returnTo')).toBe(path)

  const user = { id: 'actor' } as NonNullable<Awaited<ReturnType<typeof getMiddlewareUser>>['user']>
  jest.mocked(getMiddlewareUser).mockResolvedValue({ user, lookupFailed: false })
  await middleware(request)
  expect(resolveBlockedScreenRedirect).toHaveBeenCalledWith(request, expect.anything(), user.id)
})