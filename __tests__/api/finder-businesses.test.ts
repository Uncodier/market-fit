/** @jest-environment node */

import { randomBytes } from 'node:crypto'
import { POST, GET } from '@/app/api/finder/[...path]/route'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { userCanOnSite } from '@/lib/permissions/site-access'

jest.mock('@/lib/auth/api-site-access', () => ({ requireSiteAccess: jest.fn() }))
jest.mock('@/lib/permissions/site-access', () => ({ userCanOnSite: jest.fn() }))

const site = '11111111-1111-4111-8111-111111111111'
const leadId = '22222222-2222-4222-8222-222222222222'
const original = process.env.API_SERVER_URL
const token = randomBytes(32).toString('hex')
const backend = 'https://api.example.test'
const origin = 'https://app.example.test'
const context = { params: Promise.resolve({ path: ['businesses'] }) }
const search = { action: 'search', query: 'Bakeries', postalCode: '01000', pageToken: 'page2', minRating: 4.5 }
const lead = { action: 'lead', placeId: 'ChIJ_test' }
const details = { action: 'details', leadId }
const getSession = jest.fn()
const supabase = { auth: { getSession } }

function send(body: object, requestOrigin = origin) {
  return POST(new Request(`${origin}/api/finder/businesses`, {
    method: 'POST', body: JSON.stringify({ site_id: site, ...body }),
    headers: { 'content-type': 'application/json', origin: requestOrigin, cookie: 'session=ignored', 'x-api-key': 'ignored' },
  }), context)
}

beforeEach(() => {
  process.env.API_SERVER_URL = backend
  jest.clearAllMocks()
  ;(requireSiteAccess as jest.Mock).mockResolvedValue({ userId: 'actor', supabase })
  ;(userCanOnSite as jest.Mock).mockResolvedValue(true)
  getSession.mockResolvedValue({ data: { session: { user: { id: 'actor' }, access_token: token } } })
  ;(fetch as jest.Mock).mockReset().mockImplementation(async () => Response.json({ businesses: [] }))
})

afterAll(() => {
  if (original === undefined) delete process.env.API_SERVER_URL
  else process.env.API_SERVER_URL = original
})

it.each([search, details, lead, { ...lead, organizationId: 71, organizationName: 'Bakery', organizationDomain: 'bread.example' }])('forwards $action to the central API with only the verified user bearer', async body => {
  const result = body.action === 'lead' ? { leadId } : body.action === 'details' ? { id: 'ChIJ_test' } : { businesses: [] }
  ;(fetch as jest.Mock).mockResolvedValueOnce(Response.json(result))
  const response = await send(body)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual(result)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(requireSiteAccess).toHaveBeenCalledWith(expect.any(Request), site)
  expect(userCanOnSite).toHaveBeenCalledWith(supabase, site, body.action === 'lead' ? 'insert' : 'select')
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledWith(new URL(`${backend}/api/finder/businesses`), expect.objectContaining({
    method: 'POST', redirect: 'error', cache: 'no-store', body: JSON.stringify({ site_id: site, ...body }),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
  }))
})

it('rejects unsupported methods, foreign origins, large bodies and forged fields before dispatch', async () => {
  expect((await GET(new Request(`${origin}/api/finder/businesses`), context)).status).toBe(404)
  expect((await send(search, backend)).status).toBe(403)
  expect((await send({ ...search, query: 'x'.repeat(17_000) })).status).toBe(413)
  for (const invalid of [{ ...lead, user_id: 'other' }, { ...search, url: backend }, { ...lead, placeId: '../bad' },
    { ...lead, organizationId: -1 }, { ...lead, organizationDomain: 'https://bad.example/path' }, { ...lead, importDetails: true },
    { ...search, minRating: 4.1 }, { ...details, placeId: 'other' }, { ...lead, phone: '123' }, { action: 'unknown' }]) {
    expect((await send(invalid)).status).toBe(400)
  }
  expect(fetch).not.toHaveBeenCalled()
})

it('requires site access, action permission and a matching session', async () => {
  ;(requireSiteAccess as jest.Mock).mockResolvedValueOnce({ error: new Response(null, { status: 403 }) })
  expect((await send(search)).status).toBe(403)
  ;(userCanOnSite as jest.Mock).mockResolvedValueOnce(false)
  expect((await send(lead)).status).toBe(403)
  getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'different' }, access_token: token } } })
  expect((await send(details)).status).toBe(401)
  expect(fetch).not.toHaveBeenCalled()
})

it.each([401, 402, 403, 404, 409, 429, 502, 503])('keeps API status %i without leaking raw errors or retrying', async status => {
  ;(fetch as jest.Mock).mockResolvedValueOnce(new Response('private upstream error', { status, headers: { 'Retry-After': '12' } }))
  const response = await send(search)
  expect(response.status).toBe(status)
  expect(fetch).toHaveBeenCalledTimes(1)
  if (status === 429 || status === 503) expect(response.headers.get('retry-after')).toBe('12')
  const text = await response.text()
  expect(text).not.toContain('private upstream error')
  if (status === 402) expect(text).toContain('Insufficient credits')
})