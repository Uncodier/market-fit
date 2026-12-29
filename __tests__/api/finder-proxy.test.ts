/** @jest-environment node */

import { GET, POST, DELETE } from '@/app/api/finder/[...path]/route'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { userCanOnSite } from '@/lib/permissions/site-access'

jest.mock('@/lib/auth/api-site-access', () => ({ requireSiteAccess: jest.fn() }))
jest.mock('@/lib/permissions/site-access', () => ({ userCanOnSite: jest.fn() }))
jest.mock('next/server', () => ({ NextResponse: {
  json: (body: unknown, init: ResponseInit) => Response.json(body, init),
} }))

const siteId = '00000000-0000-4000-8000-000000000001'
const icpId = '00000000-0000-4000-8000-000000000002'
const apiOrigin = 'http://localhost:3001'
const appOrigin = 'http://localhost:3000'
const auth = { getSession: jest.fn() }
const maybeSingle = jest.fn()
const listQuery = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle }
const from = jest.fn(() => listQuery)
const originalApiUrl = process.env.API_SERVER_URL
const originalPublicApiUrl = process.env.NEXT_PUBLIC_API_SERVER_URL

function request(path: string, method = 'GET', options: { body?: unknown; headers?: Record<string, string> } = {}) {
  return new Request(`${appOrigin}/api/finder/${path}`, {
    method,
    headers: { cookie: 'sb-test=session', origin: appOrigin, ...(options.body ? { 'content-type': 'application/json' } : {}), ...options.headers },
    ...(options.body ? { body: typeof options.body === 'string' ? options.body : JSON.stringify(options.body) } : {}),
  })
}

function context(...path: string[]) {
  return { params: Promise.resolve({ path }) }
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.API_SERVER_URL = apiOrigin
  delete process.env.NEXT_PUBLIC_API_SERVER_URL
  ;(requireSiteAccess as jest.Mock).mockResolvedValue({ userId: 'user-1', supabase: { auth, from } })
  maybeSingle.mockResolvedValue({ data: { id: icpId }, error: null })
  ;(userCanOnSite as jest.Mock).mockResolvedValue(true)
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'user-1' }, access_token: 'current-user-token' } }, error: null })
  ;(fetch as jest.Mock).mockReset().mockImplementation(async () =>
    Response.json({ success: true, data: { role_query: { query: { role_title: 'Founder' } } } }))
})

afterAll(() => {
  if (originalApiUrl === undefined) delete process.env.API_SERVER_URL
  else process.env.API_SERVER_URL = originalApiUrl
  if (originalPublicApiUrl === undefined) delete process.env.NEXT_PUBLIC_API_SERVER_URL
  else process.env.NEXT_PUBLIC_API_SERVER_URL = originalPublicApiUrl
})

it('opens a saved list through the same-origin route using the validated user session', async () => {
  const response = await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))

  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(await response.json()).toEqual({ success: true, data: { role_query: { query: { role_title: 'Founder' } } } })
  expect(requireSiteAccess).toHaveBeenCalledWith(expect.any(Request), siteId)
  expect(fetch).toHaveBeenCalledWith(new URL(`${apiOrigin}/api/finder/icp?icp_id=${icpId}&site_id=${siteId}`), expect.objectContaining({
    method: 'GET', cache: 'no-store', redirect: 'error',
    headers: expect.objectContaining({ Authorization: 'Bearer current-user-token' }),
  }))
  expect((fetch as jest.Mock).mock.calls[0][1].headers).not.toHaveProperty('x-api-key')
})

it('forwards autocomplete, search, totals and query creation with site checks', async () => {
  const lookup = await GET(request(`autocomplete/industries?q=Sales%20%26%20Marketing&page=0&site_id=${siteId}`), context('autocomplete', 'industries'))
  expect(lookup.status).toBe(200)
  expect((fetch as jest.Mock).mock.calls[0][0].toString()).toBe(`${apiOrigin}/api/finder/autocomplete/industries?q=Sales+%26+Marketing&page=0&site_id=${siteId}`)

  for (const path of ['person_role_search', 'person_role_search/totals', 'person_role_search/createQuery']) {
    const payload = { site_id: siteId, person_name: ['Ada'], page: 0 }
    const response = await POST(request(path, 'POST', { body: payload }), context(...path.split('/')))
    expect(response.status).toBe(200)
    expect(fetch).toHaveBeenLastCalledWith(new URL(`${apiOrigin}/api/finder/${path}`), expect.objectContaining({
      method: 'POST', body: JSON.stringify(payload),
      headers: expect.objectContaining({ Authorization: 'Bearer current-user-token' }),
    }))
  }
  expect(requireSiteAccess).toHaveBeenCalledTimes(4)
})

it('deletes a saved list without leaking backend credentials or user cookies', async () => {
  const response = await DELETE(request(`icp?icp_id=${icpId}&site_id=${siteId}`, 'DELETE'), context('icp'))
  expect(response.status).toBe(200)
  expect((fetch as jest.Mock).mock.calls[0][1].headers).toEqual({
    Authorization: 'Bearer current-user-token', Accept: 'application/json',
  })
})

it.each(['GET', 'DELETE'])('never forwards an RLS-hidden list for %s', async method => {
  maybeSingle.mockResolvedValue({ data: null, error: null })
  const handler = method === 'GET' ? GET : DELETE
  const response = await handler(request(`icp?icp_id=${icpId}&site_id=${siteId}`, method), context('icp'))
  expect(response.status).toBe(404)
  expect(listQuery.eq).toHaveBeenCalledWith('id', icpId)
  expect(listQuery.eq).toHaveBeenCalledWith('site_id', siteId)
  expect(fetch).not.toHaveBeenCalled()
})

it('fails closed on a list access lookup failure', async () => {
  maybeSingle.mockResolvedValue({ data: null, error: { message: 'private database detail' } })
  const response = await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))
  expect(response.status).toBe(503)
  expect(await response.text()).not.toContain('private database detail')
  expect(fetch).not.toHaveBeenCalled()
})

it('does not forward deletion when the actor lacks delete permission', async () => {
  ;(userCanOnSite as jest.Mock).mockResolvedValue(false)
  const response = await DELETE(request(`icp?icp_id=${icpId}&site_id=${siteId}`, 'DELETE'), context('icp'))
  expect(response.status).toBe(403)
  expect(fetch).not.toHaveBeenCalled()
})

it('forwards selected list creation and append with operation and ownership checks', async () => {
  const payload = { site_id: siteId, request_id: icpId, person_ids: ['provider-person-42'] }
  expect((await POST(request('lists', 'POST', { body: { ...payload, name: 'My list' } }), context('lists'))).status).toBe(200)
  expect(userCanOnSite).toHaveBeenCalledWith(expect.anything(), siteId, 'insert')
  expect((await POST(request(`lists/${icpId}/people`, 'POST', { body: payload }), context('lists', icpId, 'people'))).status).toBe(200)
  expect(userCanOnSite).toHaveBeenCalledWith(expect.anything(), siteId, 'update')
  expect(listQuery.eq).toHaveBeenCalledWith('id', icpId)
})

it('rejects forged ownership, invalid selected IDs and hidden append destinations', async () => {
  const payload = { site_id: siteId, request_id: icpId, person_ids: ['person-42'], name: 'My list' }
  for (const body of [{ ...payload, user_id: 'forged' }, { ...payload, person_ids: [] }, { ...payload, person_ids: ['https://evil.example'] }]) {
    expect((await POST(request('lists', 'POST', { body }), context('lists'))).status).toBe(400)
  }
  maybeSingle.mockResolvedValue({ data: null, error: null })
  expect((await POST(request(`lists/${icpId}/people`, 'POST', { body: { site_id: siteId, request_id: icpId, person_ids: ['person-42'] } }), context('lists', icpId, 'people'))).status).toBe(404)
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects unrecognized routes, methods, malformed IDs and cross-site origins', async () => {
  expect((await GET(request(`other?site_id=${siteId}`), context('other'))).status).toBe(404)
  expect((await GET(request(`icp?icp_id=bad&site_id=${siteId}`), context('icp'))).status).toBe(400)
  expect((await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}&site_id=${siteId}`), context('icp'))).status).toBe(400)
  expect((await GET(request(`autocomplete/industries?q=hello&page=0&site_id=${siteId}`, 'GET', { headers: { origin: 'https://evil.example' } }), context('autocomplete', 'industries'))).status).toBe(403)
  expect((await POST(request('icp', 'POST', { body: { site_id: siteId } }), context('icp'))).status).toBe(404)
  expect(requireSiteAccess).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('does not forward missing or unauthorized sessions, even with a site_id supplied', async () => {
  ;(requireSiteAccess as jest.Mock).mockResolvedValueOnce({ error: Response.json({ error: 'Unauthorized' }, { status: 401 }) })
    .mockResolvedValueOnce({ error: Response.json({ error: 'Forbidden' }, { status: 403 }) })
  expect((await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))).status).toBe(401)
  expect((await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))).status).toBe(403)
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'other-user' }, access_token: 'wrong' } }, error: null })
  expect((await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))).status).toBe(401)
  expect(fetch).not.toHaveBeenCalled()
})

it('preserves upstream access errors without exposing its response or using a privileged key', async () => {
  ;(fetch as jest.Mock).mockResolvedValueOnce(Response.json({ error: { message: 'private backend detail' } }, { status: 403 }))
  const response = await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))
  expect(response.status).toBe(403)
  expect(await response.text()).not.toContain('private backend detail')
  expect((fetch as jest.Mock).mock.calls[0][1].headers).not.toHaveProperty('x-api-key')
})

it.each(['person_role_search', 'person_role_search/totals'])('distinguishes provider refusals from access denials on %s', async path => {
  const post = () => POST(request(path, 'POST', { body: { site_id: siteId, page: 1 } }), context(...path.split('/')))
  ;(fetch as jest.Mock).mockResolvedValueOnce(Response.json({
    error: 'Search service temporarily unavailable', debug: { upstream: { status: 403 }, response: 'private details' },
  }, { status: 403 })).mockResolvedValueOnce(Response.json({ error: 'Forbidden' }, { status: 403 }))
  const provider = await post()
  expect(provider.status).toBe(502)
  expect(await provider.json()).toEqual({ success: false, error: { message: 'The search provider could not complete this request. Try again later.' } })
  expect((await post()).status).toBe(403)
  ;(requireSiteAccess as jest.Mock).mockResolvedValueOnce({ error: new Response(null, { status: 403 }) })
  expect((await post()).status).toBe(403)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('keeps a terminal validation failure non-retryable even for a non-JSON upstream error', async () => {
  ;(fetch as jest.Mock).mockResolvedValueOnce(new Response('private provider error', { status: 422 }))
  const response = await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))
  expect(response.status).toBe(422)
  expect(await response.text()).not.toContain('private provider error')
})

it('preserves a throttled read and its cooldown without exposing an upstream error page', async () => {
  ;(fetch as jest.Mock).mockResolvedValueOnce(new Response('private provider error', { status: 503, headers: { 'Retry-After': '60' } }))
  const response = await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))
  expect(response.status).toBe(503)
  expect(response.headers.get('retry-after')).toBe('60')
  expect(await response.text()).not.toContain('private provider error')
})

it('does not treat a malformed successful backend response as an empty saved list', async () => {
  ;(fetch as jest.Mock).mockResolvedValueOnce(new Response('not-json', {
    status: 200, headers: { 'Content-Type': 'application/json' },
  }))
  const response = await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))
  expect(response.status).toBe(502)
  expect(await response.json()).toEqual({ success: false, error: { message: 'Finder API returned an invalid response' } })
})

it('rejects arbitrary API URLs and refuses to proxy onto the web app itself', async () => {
  for (const url of ['http://evil.example', `${appOrigin}`, 'https://user:password@api.example.com', 'https://api.example.com?target=evil']) {
    process.env.API_SERVER_URL = url
    expect((await GET(request(`icp?icp_id=${icpId}&site_id=${siteId}`), context('icp'))).status).toBe(503)
  }
  expect(fetch).not.toHaveBeenCalled()
})

it('bounds request bodies and rejects invalid payloads before contacting the backend', async () => {
  expect((await POST(request('person_role_search', 'POST', { body: { site_id: 'someone-else' } }), context('person_role_search'))).status).toBe(400)
  expect((await POST(request('person_role_search', 'POST', { body: '{' }), context('person_role_search'))).status).toBe(400)
  expect((await POST(request('person_role_search', 'POST', { body: { site_id: siteId, data: 'x'.repeat(128_001) } }), context('person_role_search'))).status).toBe(413)
  expect(fetch).not.toHaveBeenCalled()
})