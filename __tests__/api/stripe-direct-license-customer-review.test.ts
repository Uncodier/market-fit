/** @jest-environment node */
import Stripe from 'stripe'
import { redeemDirectPurchaseForSite } from '@/lib/licenses/redeem-site.server'
import { randomUUID } from 'node:crypto'
jest.mock('stripe', () => ({ __esModule: true, default: jest.fn() }))

const key = process.env.STRIPE_SECRET_KEY
afterEach(() => { if (key === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = key })
function fixture() {
  const actorId = randomUUID(), siteId = randomUUID(), licenseId = randomUUID(), token = randomUUID()
  process.env.STRIPE_SECRET_KEY = 'synthetic'
  const none = () => ({ data: [], has_more: false })
  const sdk = { customers: { retrieve: jest.fn(async () => ({ id: 'cus_1', metadata: { site_id: siteId } })) },
    subscriptions: { list: jest.fn(async () => none()) }, subscriptionSchedules: { list: jest.fn(async () => none()) },
    checkout: { sessions: { list: jest.fn(async () => ({ has_more: false, data: [{ mode: 'payment', customer: 'cus_1', status: 'complete' }] })) } } }
  jest.mocked(Stripe).mockImplementation(() => sdk as unknown as Stripe)
  const rpc = jest.fn(async (name: string) => name === 'redeem_direct_license' ? { error: { code: 'P0001', message: 'DIRECT_LICENSE_CUSTOMER_REVIEW' } } :
    name === 'claim_site_subscription_checkout' ? { data: { state: 'claimed', token } } : { error: null })
  const select = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), single: jest.fn(async () => ({ data: { stripe_customer_id: 'cus_1' } })) }
  const db = { rpc, from: () => select } as unknown as Parameters<typeof redeemDirectPurchaseForSite>[0]['db']
  return { sdk, rpc, actorId, siteId, licenseId, token, run: () => redeemDirectPurchaseForSite({ db, actorId, siteId, licenseId }) }
}
it('redeems on a credit-pack-only site with a fresh matching lease and customer attestation', async () => {
  const f = fixture(); expect((await f.run()).error).toBeNull()
  expect(f.rpc).toHaveBeenCalledWith('redeem_direct_license_checked', { p_actor_id: f.actorId, p_site_id: f.siteId,
    p_license_id: f.licenseId, p_checkout_token: f.token, p_customer_id: 'cus_1' })
})
it.each(['open','complete'])('does not race a %s ordinary subscription Checkout; leaves it untouched', async status => {
  const f = fixture(); f.sdk.checkout.sessions.list.mockResolvedValue({ has_more: false, data: [{ mode: 'subscription', customer: 'cus_1', status }] })
  expect((await f.run()).error?.message).toBe('DIRECT_LICENSE_SITE_CONFLICT')
  expect(f.rpc.mock.calls.map(c => c[0])).not.toContain('redeem_direct_license_checked')
})
it('refuses foreign customer, incomplete history and lookup outages', async () => {
  const f = fixture(); f.sdk.customers.retrieve.mockResolvedValueOnce({ id: 'cus_1', metadata: { site_id: randomUUID() } })
  expect((await f.run()).error?.message).toBe('DIRECT_LICENSE_SITE_CONFLICT')
  f.sdk.subscriptions.list.mockResolvedValueOnce({ data: [], has_more: true }); expect((await f.run()).error).toBeTruthy()
  f.sdk.subscriptions.list.mockRejectedValueOnce(new Error('timeout')); expect((await f.run()).error?.code).toBe('LICENSE_PROVIDER_UNAVAILABLE')
  expect(f.rpc.mock.calls.map(c => c[0])).not.toContain('redeem_direct_license_checked')
})
it('never consults the site customer or Stripe for ordinary successes or permission denials', async () => {
  const f = fixture(); f.rpc.mockResolvedValueOnce({ error: null }); expect((await f.run()).error).toBeNull()
  f.rpc.mockResolvedValueOnce({ error: { code: '42501', message: 'denied' } }); expect((await f.run()).error?.code).toBe('42501')
  expect(f.sdk.customers.retrieve).not.toHaveBeenCalled()
})