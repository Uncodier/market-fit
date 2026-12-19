/** @jest-environment node */
import { GET } from '@/app/api/licenses/route'
import { POST as redeem } from '@/app/api/licenses/redeem/route'
import { POST as deactivate } from '@/app/api/licenses/deactivate/route'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { redeemDirectPurchaseForSite } from '@/lib/licenses/redeem-site.server'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn(), createServiceClient: jest.fn() }))
jest.mock('@/lib/auth/api-site-access', () => ({ requireSiteAccess: jest.fn() }))
jest.mock('@/lib/licenses/redeem-site.server', () => ({ redeemDirectPurchaseForSite: jest.fn() }))

const actorId = '10000000-0000-4000-8000-000000000001'
const licenseId = '20000000-0000-4000-8000-000000000002'
const siteId = '30000000-0000-4000-8000-000000000003'
const origin = 'https://workspace.example.test'
const user = { id: actorId, email: 'buyer@example.test', email_confirmed_at: '2026-01-01T00:00:00Z' }
const license = { id: licenseId, sku: 'engine_lifetime', site_id: siteId, status: 'active', current_period_end: null }
const rpc = jest.fn(), getUser = jest.fn(), admin = { rpc: jest.fn() }
const userClient = { auth: { getUser }, rpc }
const get = (search = '') => GET(new Request(`${origin}/api/licenses${search}`))
const post = (body: unknown = { licenseId, siteId }, headers: Record<string, string> = {}) => new Request(`${origin}/api/licenses/redeem`, {
  method: 'POST', body: JSON.stringify(body), headers: { origin, host: 'workspace.example.test', 'content-type': 'application/json', ...headers },
})
function query(rows: unknown[]) {
  const single = { eq: jest.fn((_key, id) => ({ maybeSingle: () => ({ data: rows.find(row => (row as {id:string}).id === id) ?? null, error: null }) })) }
  return { ...single, order: () => ({ range: () => ({ abortSignal: () => ({ data: rows, count: rows.length, error: null }) }) }) }
}
function scope(rows: unknown[], restricted = false) {
  rpc.mockImplementation((fn: string) => {
    if (fn === 'list_my_direct_licenses') return query(rows)
    if (fn === 'current_user_has_location_restrictions') return { data: restricted, error: null }
    if (fn === 'list_my_direct_license_sites') return query([{ id: siteId, name: 'My site', owner_id: actorId }])
    throw new Error('Unexpected RPC')
  })
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(createClient).mockResolvedValue(userClient)
  jest.mocked(createServiceClient).mockResolvedValue(admin)
  getUser.mockResolvedValue({ data: { user }, error: null })
  scope([license])
  jest.mocked(requireSiteAccess).mockResolvedValue({ userId: actorId, supabase: userClient, role: 'owner', userEmail: user.email })
  admin.rpc.mockResolvedValue({ data: null, error: null })
})

it.each([[null, 401], [{ ...user, is_anonymous: true }, 403], [{ ...user, email_confirmed_at: null }, 403], [{ ...user, email: null }, 403]])(
  'enforces a real account and confirmed email on every route', async (identity, status) => {
    getUser.mockResolvedValue({ data: { user: identity }, error: null })
    for (const response of [await get(), await redeem(post()), await deactivate(post())]) {
      expect(response.status).toBe(status)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    }
    expect(rpc).not.toHaveBeenCalled(); expect(createServiceClient).not.toHaveBeenCalled()
  })

it('returns only an explicit account DTO; data never comes from an email parameter or a demo client', async () => {
  scope([{ ...license, purchaser_email: user.email, checkout_session_id: 'sensitive' }])
  expect(await (await get()).json()).toEqual({ actorId, licenses: [license], sites: [{ id: siteId, name: 'My site' }] })
  expect(createClient).toHaveBeenCalledWith(true)
  expect((await get('?email=another%40example.test')).status).toBe(400)
  expect(createServiceClient).not.toHaveBeenCalled()
})

it('distinguishes a failed read from an empty list and never returns provider detail', async () => {
  rpc.mockImplementation(() => { throw new Error('provider identifier') })
  const response = await get()
  expect(response.status).toBe(503); expect(await response.text()).not.toContain('provider identifier')
})

it('does not fetch site labels for location-scoped users', async () => {
  scope([license], true)
  expect(await (await get()).json()).toEqual({ actorId, licenses: [license], sites: [] })
  expect(rpc.mock.calls.some(([name]) => name === 'list_my_direct_license_sites')).toBe(false)
})

it('rejects forged scope, unsafe origins, invalid IDs, forms and oversized payloads without service access', async () => {
  for (const response of [await redeem(post({ licenseId, siteId, actorId })), await redeem(post({ licenseId, siteId: 'demo-demo' })),
    await deactivate(post({ licenseId, siteId, email: user.email }))]) expect(response.status).toBe(400)
  expect((await redeem(post(undefined, { origin: 'https://foreign.example.test' }))).status).toBe(403)
  expect((await redeem(post(undefined, { 'content-type': 'text/plain' }))).status).toBe(415)
  expect((await redeem(post('x'.repeat(1025)))).status).toBe(413)
  expect(createServiceClient).not.toHaveBeenCalled()
})

it('hides foreign and nonexistent licenses alike, rechecks current manager and global location scope', async () => {
  scope([])
  const missing = await redeem(post())
  expect(missing.status).toBe(403); expect(requireSiteAccess).not.toHaveBeenCalled()
  scope([license])
  const { NextResponse } = await import('next/server')
  jest.mocked(requireSiteAccess).mockResolvedValue({ error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) })
  expect((await deactivate(post())).status).toBe(403)
  expect(requireSiteAccess).toHaveBeenCalledWith(expect.any(Request), siteId, { requireManager: true, requireGlobalLocationAccess: true })
  expect(createServiceClient).not.toHaveBeenCalled()
})

it('refuses an inactive grant, a monthly release, a mismatched binding or a changed auth actor', async () => {
  for (const overrides of [{ status: 'suspended' }, { sku: 'credits_monthly' }, { site_id: actorId }]) {
    scope([{ ...license, ...overrides }]); expect((await deactivate(post())).status).toBe(409)
  }
  expect((await redeem(post())).status).toBe(409)
  scope([license]); jest.mocked(requireSiteAccess).mockResolvedValue({ role: 'admin', userId: siteId, userEmail: null, supabase: userClient })
  expect((await redeem(post())).status).toBe(403); expect(createServiceClient).not.toHaveBeenCalled()
})

it('passes only authorized IDs and never omits the deactivation binding precondition', async () => {
  expect(await (await deactivate(post())).json()).toEqual({ success: true })
  expect(admin.rpc).toHaveBeenCalledWith('deactivate_direct_license', { p_actor_id: actorId, p_license_id: licenseId, p_expected_site_id: siteId })
  scope([{ ...license, site_id: null }]); jest.mocked(redeemDirectPurchaseForSite).mockResolvedValue({ success: true, data: null, error: null, status: 204, statusText: 'No Content', count: null })
  expect(await (await redeem(post())).json()).toEqual({ success: true })
  expect(redeemDirectPurchaseForSite).toHaveBeenCalledWith({ db: admin, actorId, licenseId, siteId })
  expect(createServiceClient).toHaveBeenCalledWith(true)
})

it('returns conflicts for changed DB state, not false success or raw DB errors', async () => {
  admin.rpc.mockResolvedValueOnce({ error: { code: 'P0001', message: 'DIRECT_LICENSE_SITE_CHANGED' } })
  expect((await deactivate(post())).status).toBe(409)
  admin.rpc.mockResolvedValueOnce({ error: { code: 'XX000', message: 'confidential' } })
  const response = await deactivate(post()); expect(response.status).toBe(503)
  expect(await response.text()).not.toContain('confidential')
})