/** @jest-environment node */
import { NextRequest } from 'next/server'
import { middleware } from '@/app/middleware'
import { getMiddlewareUser } from '@/lib/supabase/middleware-client'

jest.mock('@/lib/supabase/middleware-client', () => ({ copyResponseCookies: jest.fn((_from, to) => to), getMiddlewareUser: jest.fn() }))
jest.mock('@/lib/redis/api-admission', () => ({ enforceApiAdmission: jest.fn() }))

test('existing demo entry redirects to the actual Canvas screen and allows anonymous fixture navigation', async () => {
  const client = 'demo-saas-en-123'
  const response = await middleware(new NextRequest(`http://localhost/demo?client=${client}&page=/canvas`))
  const destination = new URL(response.headers.get('location')!)
  expect(destination.pathname).toBe('/canvas')
  expect(destination.searchParams.get('client')).toBe(client)
  expect(response.cookies.get('market_fit_demo_site_id')?.value).toBe(client)
  jest.mocked(getMiddlewareUser).mockResolvedValue({ user: null, lookupFailed: false })
  const result = await middleware(new NextRequest(destination))
  expect(result.headers.get('x-middleware-next')).toBe('1')
  const plain = await middleware(new NextRequest('http://localhost/canvas'))
  expect(new URL(plain.headers.get('location')!).pathname).toBe('/auth')
  expect(fetch).not.toHaveBeenCalled()
})