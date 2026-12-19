/** @jest-environment node */
import Stripe from 'stripe'
import { POST } from '@/app/api/licenses/subscription/route'
import { createClient, createServiceClient } from '@/lib/supabase/server'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn(), createServiceClient: jest.fn() }))
const mockStripeFetch = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
jest.mock('stripe', () => {
  const SDK = jest.requireActual<typeof Stripe>('stripe')
  return { __esModule: true, default: class extends SDK {
    constructor(key: string, options: Stripe.StripeConfig) {
      super(key, { ...options, httpClient: SDK.createFetchHttpClient(mockStripeFetch) })
    }
  } }
})

const actorId = '10000000-0000-4000-8000-000000000001', licenseId = '20000000-0000-4000-8000-000000000002'
const otherId = '30000000-0000-4000-8000-000000000003', sku = 'credits_monthly'
const user = { id: actorId, email: 'current@example.test', email_confirmed_at: '2026-12-01T00:00:00Z' }
const license = { id: licenseId, sku, site_id: null, status: 'active', current_period_end: '2027-01-01T00:00:00Z' }
const row = { id: licenseId, sku, status: 'active', purchaser_user_id: null, checkout_session_id: 'cs_test_Original', subscription_id: 'sub_Original' }
const metadata = { type: 'direct_license', sku }, subId = row.subscription_id, customer = 'cus_Purchaser'
const price = { id: 'price_Monthly', product: 'prod_makinari_credits_monthly', type: 'recurring', billing_scheme: 'per_unit',
  recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' }, unit_amount: 1000, unit_amount_decimal: '1000', currency: 'usd', livemode: false }
const item = { subscription: subId, quantity: 1, price, current_period_end: 1798761600 }
const sub = { id: subId, status: 'active', customer, livemode: false, items: { data: [item], has_more: false }, metadata,
  schedule: null, pending_update: null, application: null, on_behalf_of: null, transfer_data: null, ended_at: null, cancel_at_period_end: false, cancel_at: null }
const session = { id: row.checkout_session_id, payment_link: 'plink_Original', customer, livemode: false, metadata,
  mode: 'subscription', payment_status: 'paid', status: 'complete', subscription: sub, customer_details: { email: 'checkout@example.test' } }
const origin = 'https://app.example.test'
const post = (body: string = JSON.stringify({ licenseId }), headers: Record<string, string> = {}, search = '') =>
  POST(new Request(`${origin}/api/licenses/subscription${search}`, { method: 'POST', body,
    headers: { 'content-type': 'application/json', origin, host: 'app.example.test', ...headers } }))

const rpc = jest.fn(), from = jest.fn(), getUser = jest.fn(), ownedRow = jest.fn(), privateRow = jest.fn()
function byId(single: jest.Mock) {
  return { eq: (name: string, value: string) => {
    if (name !== 'id' || value !== licenseId) throw new Error('Unscoped license read')
    return { maybeSingle: single }
  } }
}
let checkout: object, updateBody: object, posted: string[]
beforeEach(() => {
  jest.resetAllMocks()
  jest.replaceProperty(process, 'env', { ...process.env, STRIPE_SECRET_KEY: 'sk_test_offline',
    STRIPE_CREDITS_MONTHLY_PRICE_ID: price.id, VERCEL_ENV: 'preview' })
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser }, rpc })
  jest.mocked(createServiceClient).mockResolvedValue({ from })
  getUser.mockResolvedValue({ data: { user }, error: null })
  ownedRow.mockResolvedValue({ data: license, error: null }); privateRow.mockResolvedValue({ data: row, error: null })
  rpc.mockImplementation(name => {
    if (name !== 'list_my_direct_licenses') throw new Error('Unexpected user RPC')
    return byId(ownedRow)
  })
  from.mockImplementation(name => {
    if (name !== 'stripe_direct_licenses') throw new Error('Unexpected table')
    return { select: () => byId(privateRow) }
  })
  checkout = session; updateBody = { ...sub, cancel_at_period_end: true }; posted = []
  mockStripeFetch.mockImplementation(async (url, init) => {
    const dest = new URL(String(url))
    if (dest.origin === 'https://api.stripe.com' && dest.pathname === `/v1/checkout/sessions/${row.checkout_session_id}` && init?.method === 'GET') {
      expect(dest.searchParams.getAll('expand[0]')).toEqual(['subscription'])
      return Response.json(checkout)
    }
    if (dest.origin === 'https://api.stripe.com' && dest.pathname === `/v1/subscriptions/${subId}` && init?.method === 'POST') {
      posted.push(String(init.body))
      return Response.json(updateBody)
    }
    return Response.json({ error: { message: 'Unexpected provider call' } }, { status: 400 })
  })
})
afterEach(() => { jest.restoreAllMocks() })

it.each([[null, 401], [{ ...user, is_anonymous: true }, 403], [{ ...user, email_confirmed_at: null }, 403]])(
  'requires a real, authenticated, verified purchaser', async (identity, code) => {
    getUser.mockResolvedValue({ data: { user: identity }, error: null })
    const response = await post(); expect(response.status).toBe(code)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(rpc).not.toHaveBeenCalled(); expect(createServiceClient).not.toHaveBeenCalled(); expect(mockStripeFetch).not.toHaveBeenCalled()
  })

it('rejects CSRF, forms, malformed/oversized requests and forged provider or actor inputs', async () => {
  for (const [extra, status] of [[{ origin: 'https://other.example.test' }, 403], [{ origin: '' }, 403],
    [{ 'sec-fetch-site': 'cross-site' }, 403], [{ 'content-type': 'text/plain' }, 415]] as const) {
    expect((await post(undefined, extra)).status).toBe(status)
  }
  for (const extra of [{ actorId }, { email: user.email }, { siteId: otherId }, { subscriptionId: subId },
    { customer }, { returnUrl: origin }, { cancelAtPeriodEnd: false }]) expect((await post(JSON.stringify({ licenseId, ...extra }))).status).toBe(400)
  expect((await post(undefined, {}, '?portal=true')).status).toBe(400)
  expect((await post('[')).status).toBe(400); expect((await post('{"licenseId":"sub_Original"}')).status).toBe(400)
  expect((await post(' '.repeat(1025))).status).toBe(413)
  expect(rpc).not.toHaveBeenCalled(); expect(createServiceClient).not.toHaveBeenCalled(); expect(mockStripeFetch).not.toHaveBeenCalled()
})

it('gives site managers, strangers, missing licenses, lifetime and revoked purchases no access', async () => {
  for (const data of [null, { ...license, sku: 'engine_lifetime' }, { ...license, status: 'revoked' }]) {
    ownedRow.mockResolvedValue({ data, error: null })
    const res = await post(); expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'This monthly license is not available to this account.' })
  }
  expect(createServiceClient).not.toHaveBeenCalled(); expect(mockStripeFetch).not.toHaveBeenCalled()
})

it('refuses a changed binding, purchaser pin or status before any provider request', async () => {
  for (const data of [null, { ...row, id: otherId }, { ...row, sku: 'foundry_lifetime' },
    { ...row, status: 'revoked' }, { ...row, purchaser_user_id: otherId }]) {
    privateRow.mockResolvedValue({ data, error: null }); expect((await post()).status).toBe(404)
  }
  privateRow.mockResolvedValue({ data: { ...row, subscription_id: 'not-a-provider-id' } }); expect((await post()).status).toBe(409)
  expect(mockStripeFetch).not.toHaveBeenCalled()
})

it.each(['pending', 'pinned'])('stops only the %s monthly purchase; no customer-wide or entitlement mutations', async state => {
  if (state === 'pinned') privateRow.mockResolvedValue({ data: { ...row, purchaser_user_id: actorId } })
  const res = await post(); expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ success: true }); expect(posted).toEqual(['cancel_at_period_end=true'])
  expect(createClient).toHaveBeenCalledWith(true); expect(createServiceClient).toHaveBeenCalledWith(true, { access: 'system' })
  expect(mockStripeFetch).toHaveBeenCalledTimes(2); expect(rpc).toHaveBeenCalledTimes(2); expect(from).toHaveBeenCalledTimes(1)
})

it('leaves prepaid coverage alone and allows a suspended/unassigned purchaser to stop future renewal', async () => {
  ownedRow.mockResolvedValue({ data: { ...license, status: 'expired' } }); privateRow.mockResolvedValue({ data: { ...row, status: 'suspended' } })
  checkout = { ...session, subscription: { ...sub, status: 'past_due' } }; updateBody = { ...sub, status: 'past_due', cancel_at_period_end: true }
  expect((await post()).status).toBe(200); expect(posted).toEqual(['cancel_at_period_end=true'])
})

it('rechecks purchaser authorization after the provider read; a concurrent claim or revoked session wins', async () => {
  ownedRow.mockResolvedValueOnce({ data: license }).mockResolvedValueOnce({ data: null })
  expect((await post()).status).toBe(404); expect(mockStripeFetch).toHaveBeenCalledTimes(1); expect(posted).toEqual([])
})

it('refuses a wrong or unpaid Checkout, mismatched customer/subscription, or test-mode object in production', async () => {
  for (const diff of [{ id: 'cs_test_Other' }, { mode: 'payment' }, { payment_status: 'unpaid' }, { payment_link: null },
    { metadata: { type: 'subscription', sku } }, { subscription: subId }, { subscription: { ...sub, customer: 'cus_Other' } },
    { subscription: { ...sub, id: 'sub_Other' } }]) {
    checkout = { ...session, ...diff }; expect((await post()).ok).toBe(false)
  }
  process.env.VERCEL_ENV = 'production'; checkout = session
  expect((await post()).ok).toBe(false); expect(posted).toEqual([])
})

it('requires the single dedicated $10 USD monthly item, not site billing, Connect, a schedule or an add-on', async () => {
  for (const overrides of [{ metadata: { type: 'site_subscription' } }, { application: 'ca_App' }, { on_behalf_of: 'acct_Other' },
    { transfer_data: {} }, { schedule: 'sub_sched_1' }, { pending_update: {} }, { items: { data: [item, item], has_more: false } },
    { items: { data: [item], has_more: true } }, ...[{ quantity: 2 }, { subscription: 'sub_Other' },
      ...[{ id: 'price_Addon' }, { product: 'prod_Another' }, { currency: 'eur' }, { unit_amount: 1200 },
        { recurring: { ...price.recurring, interval: 'year' } }].map(diff => ({ price: { ...price, ...diff } }))]
      .map(diff => ({ items: { data: [{ ...item, ...diff }], has_more: false } }))]) {
    checkout = { ...session, subscription: { ...sub, ...overrides } }
    expect((await post()).ok).toBe(false)
  }
  expect(posted).toEqual([])
})

it('does not write on replay, custom cancellation dates or terminal states', async () => {
  for (const [diff, status] of [[{ cancel_at_period_end: true }, 200], [{ cancel_at: item.current_period_end }, 200],
    [{ cancel_at: item.current_period_end - 500 }, 409], [{ status: 'canceled' }, 409], [{ status: 'incomplete_expired' }, 409]] as const) {
    checkout = { ...session, subscription: { ...sub, ...diff } }; expect((await post()).status).toBe(status)
  }
  expect(posted).toEqual([])
})

it('two overlapping requests can only set the same flag on the same subscription', async () => {
  // Both initial reads see renewal still enabled. Each write is a setter, not a toggle.
  const responses = await Promise.all([post(), post()])
  expect(responses.map(r => r.status)).toEqual([200, 200]); expect(posted).toEqual(Array(2).fill('cancel_at_period_end=true'))
  const writes = mockStripeFetch.mock.calls.filter(([,init]) => init?.method === 'POST')
  expect(writes.every(([,init]) => new Headers(init?.headers).has('idempotency-key'))).toBe(true)
})

it('does not acknowledge an unconfirmed provider update; a subsequent request reconciles actual state', async () => {
  updateBody = sub
  const res = await post(); expect(res.status).toBe(503); expect(await res.text()).not.toContain(subId)
  checkout = { ...session, subscription: { ...sub, cancel_at_period_end: true } }
  expect((await post()).status).toBe(200); expect(posted).toEqual(['cancel_at_period_end=true'])
})

it('fails closed without exposing database/provider details', async () => {
  const detail = 'private provider diagnostics'
  privateRow.mockResolvedValueOnce({ error: { message: detail } })
  const db = await post(); expect(db.status).toBe(503); expect(await db.text()).not.toContain(detail)
  expect(mockStripeFetch).not.toHaveBeenCalled()
  mockStripeFetch.mockResolvedValueOnce(Response.json({ error: { message: detail } }, { status: 400 }))
  const provider = await post(); expect(provider.status).toBe(503); expect(await provider.text()).not.toContain(detail)
  expect(posted).toEqual([])
})