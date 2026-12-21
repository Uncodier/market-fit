/** @jest-environment node */
import { NextRequest } from 'next/server'
import Stripe from 'stripe'
import { randomUUID } from 'node:crypto'

const mockStripeFetch = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
const mockCreateServiceClient = jest.fn()
const mockInvite = jest.fn()
jest.mock('@/lib/licenses/direct-license-invite.server', () => ({ deliverDirectLicenseInvite: mockInvite }))
jest.mock('@/lib/supabase/server', () => ({ createServiceClient: mockCreateServiceClient }))
jest.mock('stripe', () => {
  const SDK = jest.requireActual<typeof Stripe>('stripe')
  return { __esModule: true, default: class extends SDK {
    constructor(key: string, options: Stripe.StripeConfig) {
      super(key, { ...options, httpClient: SDK.createFetchHttpClient(mockStripeFetch), maxNetworkRetries: 0 })
    }
  } }
})

const secret = 'whsec_direct_offline', priceId = 'price_EngineOffline', amount = 35000
const signer = new Stripe('sk_test_signer_offline')
const metadata = { type: 'direct_license', sku: 'engine_lifetime' }
const before = { key: process.env.STRIPE_SECRET_KEY, secret: process.env.STRIPE_WEBHOOK_SECRET, price: process.env.STRIPE_ENGINE_LIFETIME_PRICE_ID,
  target: process.env.NEXT_PUBLIC_SUPABASE_URL, pin: process.env.DIRECT_LICENSE_TEST_DATABASE_ORIGIN }
let post: typeof import('@/app/api/stripe/webhook/route').POST
beforeAll(async () => {
  process.env.DIRECT_LICENSE_TEST_DATABASE_ORIGIN = process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://sandbox.example.test'
  process.env.STRIPE_SECRET_KEY = 'sk_test_offline_direct'
  process.env.STRIPE_WEBHOOK_SECRET = secret
  process.env.STRIPE_ENGINE_LIFETIME_PRICE_ID = priceId
  post = (await import('@/app/api/stripe/webhook/route')).POST
})
afterAll(() => {
  for (const [key,value] of [['STRIPE_SECRET_KEY',before.key],['STRIPE_WEBHOOK_SECRET',before.secret],['STRIPE_ENGINE_LIFETIME_PRICE_ID',before.price],
    ['NEXT_PUBLIC_SUPABASE_URL',before.target],['DIRECT_LICENSE_TEST_DATABASE_ORIGIN',before.pin]]) {
    if (value === undefined) delete process.env[key!]
    else process.env[key!] = value
  }
})

function harness() {
  const email = 'checkout-owner@example.test', license = randomUUID()
  const charge = { id: 'ch_confirmed', payment_intent: 'pi_confirmed', customer: 'cus_confirmed', currency: 'usd',
    livemode: false, amount, amount_captured: amount, amount_refunded: 0, disputed: false, refunded: false,
    status: 'succeeded', paid: true, captured: true }
  const responses: Record<string,object> = {
    '/v1/checkout/sessions/cs_test_confirmed': { id: 'cs_test_confirmed', metadata, status: 'complete', payment_status: 'paid',
      mode: 'payment', payment_link: 'plink_confirmed', customer: 'cus_confirmed', payment_intent: 'pi_confirmed',
      livemode: false, customer_details: { email }, currency: 'usd', amount_total: amount, amount_subtotal: amount,
      total_details: { amount_shipping: null, amount_discount: 0, amount_tax: 0 } },
    '/v1/checkout/sessions/cs_test_confirmed/line_items': { has_more: false, data: [{ quantity: 1, currency: 'usd',
      amount_total: amount, amount_subtotal: amount, amount_tax: 0, amount_discount: 0,
      price: { id: priceId, product: 'prod_makinari_engine_lifetime', currency: 'usd', type: 'one_time', livemode: false,
        billing_scheme: 'per_unit', recurring: null, unit_amount: amount, unit_amount_decimal: String(amount) } }] },
    '/v1/payment_intents/pi_confirmed': { id: 'pi_confirmed', metadata, customer: 'cus_confirmed', status: 'succeeded', livemode: false,
      currency: 'usd', amount, amount_received: amount, latest_charge: charge },
    '/v1/charges/ch_confirmed': charge,
  }
  mockStripeFetch.mockReset().mockImplementation(async (url, init) => {
    const dest = new URL(String(url))
    const result = dest.origin === 'https://api.stripe.com' && init?.method === 'GET' && responses[dest.pathname]
    if (!result) throw new Error('Unexpected Stripe read')
    return Response.json(result)
  })
  const done = new Set<string>()
  const rpc = jest.fn(async (name: string, args: Record<string,string>) => {
    switch (name) {
      case 'claim_stripe_webhook_event': return { data: done.has(args.p_event_id) ? { attempt_count: 1, outcome: 'processed' } :
        { attempt_count: 1, outcome: 'claimed', claim_token: args.p_claim_token } }
      case 'complete_stripe_webhook_event': done.add(args.p_event_id); return { data: true }
      case 'fail_stripe_webhook_event': return { data: true }
      case 'settle_direct_license': return { data: license }
      case 'expire_lifetime_launch': return { data: null }
      case 'revoke_direct_license': return { data: null }
      case 'revoke_stripe_late_renewal_access': return { data: 'revoked' }
      default: throw new Error('Unexpected RPC')
    }
  })
  mockInvite.mockReset()
  const saleLookup = jest.fn(async () => ({ data: null, error: null }))
  mockCreateServiceClient.mockReset().mockResolvedValue({ rpc, from: (table: string) => {
    if (table !== 'sales') throw new Error('Unexpected table')
    return { select: () => ({ eq: () => ({ maybeSingle: saleLookup }) }) }
  } })
  const payload = JSON.stringify({ id: 'evt_direct_offline', object: 'event', type: 'checkout.session.completed',
    livemode: false, created: Math.floor(Date.now()/1000), data: { object: { id: 'cs_test_confirmed', payment_status: 'unpaid', customer_email: 'wrong@example.test' } } })
  const signature = signer.webhooks.generateTestHeaderString({ payload, secret })
  const deliver = (body = payload, sig: string | null = signature) => post(new NextRequest('https://platform.example.test/api/stripe/webhook',
    { method: 'POST', body, headers: sig ? { 'stripe-signature': sig } : {} }))
  return { deliver, rpc, email, license, payload, charge, saleLookup }
}

it('releases only the session identified by a signed launch expiration', async () => {
  const h = harness()
  const payload = JSON.stringify({ ...JSON.parse(h.payload), type: 'checkout.session.expired', data: { object: {
    id: 'cs_test_expired', livemode: false, status: 'expired', metadata: { campaign: 'lifetime_v1' },
  } } })
  const signature = signer.webhooks.generateTestHeaderString({ payload, secret })
  expect((await h.deliver(payload, signature)).status).toBe(200)
  expect(h.rpc).toHaveBeenCalledWith('expire_lifetime_launch', { p_checkout: 'cs_test_expired' })
  expect(mockInvite).not.toHaveBeenCalled()
})

it('rejects tampering and absent signatures before any service or provider read', async () => {
  const h = harness(), log = jest.spyOn(console,'error').mockImplementation(() => {})
  try {
    expect((await h.deliver(h.payload,null)).status).toBe(400)
    expect((await h.deliver(h.payload + ' ')).status).toBe(400)
    expect(mockCreateServiceClient).not.toHaveBeenCalled()
    expect(mockStripeFetch).not.toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('wrong@example.test')
  } finally { log.mockRestore() }
})

it('claims before purchase, retries invitation after settlement, and acknowledges processed replay without another read', async () => {
  const h = harness(), log = jest.spyOn(console,'error').mockImplementation(() => {})
  try {
    mockInvite.mockRejectedValueOnce(new Error(`private provider error: ${h.email}`))
    const failed = await h.deliver()
    expect(failed.status).toBe(500)
    expect(await failed.text()).not.toContain(h.email)
    expect(JSON.stringify(log.mock.calls)).not.toContain(h.email)
    expect(h.rpc.mock.calls.map(([name]) => name)).toEqual(['claim_stripe_webhook_event','settle_direct_license','fail_stripe_webhook_event'])
    expect(h.rpc.mock.calls[2][1].p_error_message).not.toContain(h.email)
    expect((await h.deliver()).status).toBe(200)
    expect(mockInvite).toHaveBeenCalledWith(h.license, h.email)
    expect(h.rpc.mock.calls.filter(([name]) => name === 'settle_direct_license').map(([,args]) => args.p_payment_intent_id)).toEqual(['pi_confirmed','pi_confirmed'])
    const reads = mockStripeFetch.mock.calls.length
    expect(await (await h.deliver()).json()).toMatchObject({ message: 'Event already processed' })
    expect(mockStripeFetch).toHaveBeenCalledTimes(reads)
    expect(mockCreateServiceClient).toHaveBeenCalledWith(true, { access: 'system' })
  } finally { log.mockRestore() }
})

it('fences a direct reversal without swallowing the existing late-renewal and commerce handlers', async () => {
  const h = harness()
  h.charge.amount_refunded = 100
  const payload = JSON.stringify({ ...JSON.parse(h.payload), type: 'charge.refunded', data: { object: h.charge } })
  const response = await h.deliver(payload, signer.webhooks.generateTestHeaderString({ payload, secret }))
  expect(response.status).toBe(200)
  expect(h.rpc.mock.calls.map(([name]) => name)).toEqual(['claim_stripe_webhook_event','revoke_direct_license','revoke_stripe_late_renewal_access','complete_stripe_webhook_event'])
  expect(h.saleLookup).toHaveBeenCalled()
  expect(mockInvite).not.toHaveBeenCalled()
})