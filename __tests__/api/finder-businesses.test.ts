/** @jest-environment node */

import { POST } from '@/app/api/finder/businesses/route'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { userCanOnSite } from '@/lib/permissions/site-access'
import { checkRateLimit } from '@/lib/redis/control-plane'

jest.mock('@/lib/auth/api-site-access', () => ({ requireSiteAccess: jest.fn() }))
jest.mock('@/lib/permissions/site-access', () => ({ userCanOnSite: jest.fn() }))
jest.mock('@/lib/redis/control-plane', () => ({ checkRateLimit: jest.fn(), rateLimitError: () => new Response(null, { status: 429 }) }))

const site = '11111111-1111-4111-8111-111111111111'
const leadId = '22222222-2222-4222-8222-222222222222'
const key = process.env.GOOGLE_PLACES_API_KEY
const leads = { insert: jest.fn(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle: jest.fn() }
const from = jest.fn(() => leads)
const search = { action: 'search', query: 'Bakeries', location: 'London', pageToken: 'page2' }
const lead = { action: 'lead', placeId: 'ChIJ_test' }
const place = { id: lead.placeId, displayName: { text: 'Bakery 42' }, internationalPhoneNumber: '+44 2000',
  websiteUri: 'javascript:void(0)', attributions: [{ provider: 'Additional source', providerUri: 'https://example.org/' }] }

function send(payload: object, origin = 'http://localhost') {
  return POST(new Request('http://localhost/api/finder/businesses', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ site_id: site, ...payload }),
  }))
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.GOOGLE_PLACES_API_KEY = 'test-only'
  ;(requireSiteAccess as jest.Mock).mockResolvedValue({ userId: 'actor', supabase: { from } })
  ;(userCanOnSite as jest.Mock).mockResolvedValue(true)
  ;(checkRateLimit as jest.Mock).mockResolvedValue({ allowed: true })
  ;(fetch as jest.Mock).mockReset().mockImplementation(async () => Response.json({ places: [place], nextPageToken: 'more' }))
  leads.insert.mockResolvedValue({ error: null })
  leads.maybeSingle.mockResolvedValue({ data: { id: leadId }, error: null })
})
afterAll(() => {
  if (key === undefined) delete process.env.GOOGLE_PLACES_API_KEY
  else process.env.GOOGLE_PLACES_API_KEY = key
})

it.each([401, 403])('stops before Google or CRM on session or foreign site denial (%s)', async status => {
  ;(requireSiteAccess as jest.Mock).mockResolvedValue({ error: new Response(null, { status }) })
  for (const request of [search, lead, { action: 'details', leadId }]) expect((await send(request)).status).toBe(status)
  expect(fetch).not.toHaveBeenCalled()
  expect(from).not.toHaveBeenCalled()
})

it('checks insert permission independently of search', async () => {
  ;(userCanOnSite as jest.Mock).mockResolvedValue(false)
  expect((await send(lead)).status).toBe(403)
  expect(userCanOnSite).toHaveBeenCalledWith({ from }, site, 'insert')
  expect(from).not.toHaveBeenCalled()
})

it('bounds requests, rejects cross-origin and never trusts extra Google or ownership fields', async () => {
  expect((await send(search, 'https://other.example')).status).toBe(403)
  expect((await send({ ...search, query: 'a'.repeat(17_000) })).status).toBe(413)
  for (const invalid of [{ ...search, query: ' ' }, { ...search, url: 'https://example.org' },
    { ...lead, user_id: 'other' }, { ...lead, placeId: '../path' }, { ...lead, phone: '123' }]) {
    expect((await send(invalid)).status).toBe(400)
  }
  expect(fetch).not.toHaveBeenCalled()
  expect(from).not.toHaveBeenCalled()
})

it('uses a fixed endpoint, token, field mask and safe projection with attribution', async () => {
  const response = await send(search)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(await response.json()).toEqual({ businesses: [{ name: 'Bakery 42', id: lead.placeId, phone: '+44 2000',
    attributions: [{ name: 'Additional source', url: 'https://example.org/' }] }], nextPageToken: 'more' })
  const [target, options] = (fetch as jest.Mock).mock.calls[0]
  expect(target).toBe('https://places.googleapis.com/v1/places:searchText')
  expect(options.headers['X-Goog-FieldMask']).toContain('places.websiteUri')
  expect(options.redirect).toBe('error')
  expect(JSON.parse(options.body)).toEqual({ textQuery: 'Bakeries, London', languageCode: 'en', pageToken: 'page2', pageSize: 10 })
  expect(from).not.toHaveBeenCalled()
})

it('maps advanced filters to Places and associates travel data with its matching result', async () => {
  const center = { latitude: 19, longitude: -99 }
  const routing = { origin: center, travelMode: 'DRIVE', routeModifiers: { avoidTolls: true }, routingPreference: 'TRAFFIC_AWARE' }
  ;(fetch as jest.Mock).mockResolvedValueOnce(Response.json({ places: [{ ...place, postalAddress: { postalCode: '01000' },
    priceLevel: 'PRICE_LEVEL_INEXPENSIVE', currentOpeningHours: { openNow: true } }],
    routingSummaries: [{ legs: [{ distanceMeters: 4200, duration: '610s' }] }] }))
  const response = await send({ ...search, location: 'CDMX', regionCode: 'MX', postalCode: '01000', language: 'es-419',
    includedType: 'bakery', openNow: true, minRating: 4.5, strictTypeFiltering: true, pageSize: 20,
    priceLevels: ['PRICE_LEVEL_INEXPENSIVE', 'PRICE_LEVEL_MODERATE'], rankPreference: 'DISTANCE',
    includeFutureOpeningBusinesses: true, includePureServiceAreaBusinesses: true,
    area: { mode: 'circle', center, radius: 5000 }, routing, polyline: 'abcd',
    minimumChargingRateKw: 40, connectorTypes: ['NACS'] })
  expect(response.status).toBe(200)
  const options = (fetch as jest.Mock).mock.calls[0][1]
  expect(options.headers['X-Goog-FieldMask']).toContain('routingSummaries')
  expect(JSON.parse(options.body)).toEqual({ textQuery: 'Bakeries, CDMX, 01000', regionCode: 'MX', languageCode: 'es-419',
    includedType: 'bakery', openNow: true, minRating: 4.5, strictTypeFiltering: true, pageSize: 20, pageToken: 'page2',
    priceLevels: ['PRICE_LEVEL_INEXPENSIVE', 'PRICE_LEVEL_MODERATE'], rankPreference: 'DISTANCE',
    includeFutureOpeningBusinesses: true, includePureServiceAreaBusinesses: true,
    locationBias: { circle: { center, radius: 5000 } }, routingParameters: routing,
    searchAlongRouteParameters: { polyline: { encodedPolyline: 'abcd' } },
    evOptions: { minimumChargingRateKw: 40, connectorTypes: ['EV_CONNECTOR_TYPE_NACS'] } })
  expect((await response.json()).businesses[0]).toMatchObject({ price: '$', openNow: true, postalCode: '01000',
    route: { distance: 4.2, minutes: 11 } })
})

it('rejects invalid filters before spending any quota', async () => {
  for (const fields of [{ pageSize: 21 }, { minRating: 4.1 }, { priceLevels: ['PRICE_LEVEL_FREE'] },
    { includedType: 'bogus' }, { strictTypeFiltering: true }, { postalCode: '***' }, { regionCode: 'ZZ' },
    { area: { mode: 'circle', radius: 50001, center: { latitude: 0, longitude: 0 } } },
    { routing: { travelMode: 'DRIVE' } }, { routing: { travelMode: 'WALK', origin: { latitude: 0, longitude: 0 }, routeModifiers: { avoidTolls: true } } },
    { area: { mode: 'restrict', rectangle: { low: { latitude: 10, longitude: 20 }, high: { latitude: 1, longitude: 30 } } } }]) {
    expect((await send({ ...search, ...fields })).status).toBe(400)
  }
  expect(fetch).not.toHaveBeenCalled()
  expect(checkRateLimit).not.toHaveBeenCalled()
})

it('fails closed without configuration or request admission', async () => {
  ;(checkRateLimit as jest.Mock).mockResolvedValue({ allowed: false })
  expect((await send(search)).status).toBe(429)
  delete process.env.GOOGLE_PLACES_API_KEY
  expect((await send(search)).status).toBe(503)
  expect(fetch).not.toHaveBeenCalled()
})

it('distinguishes empty results from provider failures without leaking response data', async () => {
  ;(fetch as jest.Mock).mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({ error: 'private' }, { status: 403 }))
  expect(await (await send(search)).json()).toEqual({ businesses: [] })
  const response = await send(search)
  expect(response.status).toBe(502)
  expect(await response.text()).not.toContain('private')
})

it('deduplicates business leads per site and returns only visible IDs', async () => {
  leads.insert.mockResolvedValueOnce({ error: null }).mockResolvedValue({ error: { code: '23505' } })
  const [a, b] = await Promise.all([send(lead), send(lead)])
  const row = leads.insert.mock.calls[0][0]
  expect(leads.insert.mock.calls[1][0]).toEqual(row)
  expect(row).toMatchObject({ site_id: site, user_id: 'actor', company: { google_place_id: lead.placeId }, status: 'new' })
  expect(await a.json()).toEqual({ leadId: row.id })
  expect(await b.json()).toEqual({ leadId: row.id })
  leads.maybeSingle.mockResolvedValueOnce({ data: null })
  expect((await send(lead)).status).toBe(409)
  await send({ ...lead, site_id: leadId })
  expect(leads.insert.mock.calls[3][0].id).not.toBe(row.id)
  expect(fetch).not.toHaveBeenCalled()
})

it('only fetches live details for a visible, same-site lead reference', async () => {
  const request = { action: 'details', leadId }
  expect((await send(request)).status).toBe(404)
  expect(fetch).not.toHaveBeenCalled()
  leads.maybeSingle.mockResolvedValueOnce({ data: { company: { google_place_id: lead.placeId } } })
  ;(fetch as jest.Mock).mockResolvedValueOnce(Response.json(place))
  expect((await send(request)).status).toBe(200)
  expect(leads.eq).toHaveBeenCalledWith('site_id', site)
  expect(leads.eq).toHaveBeenCalledWith('id', leadId)
  expect(fetch).toHaveBeenCalledWith(`https://places.googleapis.com/v1/places/${lead.placeId}`, expect.objectContaining({ method: 'GET' }))
})