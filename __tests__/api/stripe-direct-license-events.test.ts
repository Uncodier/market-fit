/** @jest-environment node */
import type Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import { handleCheckoutSessionCompleted } from '@/app/api/stripe/webhook/checkout-session-handler'
import { fenceDirectPaymentReversal, handleDirectLifecycle } from '@/app/api/stripe/webhook/direct-license-events'
import { platformEvent } from '@/app/api/stripe/webhook/direct-license-evidence'
import { stages } from '@/config/lifetime-launch.json'
import terms from '@/config/lifetime-license-terms.json'

const mockInvite = jest.fn()
jest.mock('@/lib/licenses/direct-license-invite.server', () => ({ deliverDirectLicenseInvite: mockInvite }))

const skus = ['engine_lifetime', 'foundry_lifetime', 'credits_monthly'] as const
type Sku = typeof skus[number]
const id = '89e94e92-3e87-4157-8cc0-b0fc4634785c'
const key = (sku: Sku) => `STRIPE_${sku.toUpperCase()}_PRICE_ID`
const prices = skus.map(sku => process.env[key(sku)])
const savedTarget = process.env.NEXT_PUBLIC_SUPABASE_URL, savedPin = process.env.DIRECT_LICENSE_TEST_DATABASE_ORIGIN
const priceId = (sku: Sku) => `price_${sku.replace('_', '')}`
const page = <T>(item: T) => ({ has_more: false, data: [item] })
const event = (type: string, object: object) => ({ type, id: 'evt_test', livemode: false, data: { object } }) as Stripe.Event
beforeEach(() => {
  process.env.DIRECT_LICENSE_TEST_DATABASE_ORIGIN = process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://sandbox.example.test'
  mockInvite.mockReset()
  skus.forEach(sku => { process.env[key(sku)] = priceId(sku) })
})
afterAll(() => skus.forEach((sku, i) => {
  if (prices[i] === undefined) delete process.env[key(sku)]
  else process.env[key(sku)] = prices[i]
}))
afterAll(() => {
  for (const [key,value] of [['NEXT_PUBLIC_SUPABASE_URL',savedTarget],['DIRECT_LICENSE_TEST_DATABASE_ORIGIN',savedPin]] as const) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value
  }
})
it('refuses a sandbox payment on unpinned or shared billing databases even from a local process', () => {
  const e = event('checkout.session.completed', {})
  expect(platformEvent(e)).toBe(true)
  delete process.env.DIRECT_LICENSE_TEST_DATABASE_ORIGIN; expect(platformEvent(e)).toBe(false)
  process.env.DIRECT_LICENSE_TEST_DATABASE_ORIGIN = process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.makinari.com'
  expect(platformEvent(e)).toBe(false)
})

function harness(sku: Sku = 'engine_lifetime') {
  const month = sku === 'credits_monthly', amount = month ? 1000 : 27900
  const metadata = { type: 'direct_license', sku, email: 'untrusted@example.test', site_id: 'ignored' }
  const price = { id: priceId(sku), product: `prod_makinari_${sku}`, livemode: false, billing_scheme: 'per_unit',
    currency: 'usd', unit_amount: amount, unit_amount_decimal: String(amount), type: month ? 'recurring' : 'one_time',
    recurring: month ? { interval: 'month', interval_count: 1, usage_type: 'licensed' } : null }
  const line = { quantity: 1, price, currency: 'usd', amount_subtotal: amount, amount_total: amount, amount_discount: 0, amount_tax: 0 }
  const session = { id: 'cs_test_license', mode: month ? 'subscription' : 'payment', livemode: false,
    subscription: month ? 'sub_renew' : null, invoice: month ? 'in_first' : null, payment_link: 'plink_test',
    metadata, status: 'complete', payment_status: 'paid', currency: 'usd', amount_subtotal: amount, amount_total: amount,
    total_details: { amount_tax: 0, amount_discount: 0, amount_shipping: null }, presentment_details: { presentment_currency: 'eur', presentment_amount: 12345 },
    payment_intent: month ? null : 'pi_paid', customer: 'cus_test', customer_details: { email: '  Verified@Example.test  ' } }
  const charge = { id: 'ch_final', currency: 'usd', amount, amount_captured: amount, amount_refunded: 0,
    livemode: false, captured: true, paid: true, status: 'succeeded', customer: 'cus_test', refunded: false, disputed: false, payment_intent: 'pi_paid' }
  const intent = { id: 'pi_paid', customer: 'cus_test', currency: 'usd', amount, amount_received: amount, status: 'succeeded',
    latest_charge: charge, livemode: false, metadata: { ...metadata } }
  const date = new Date(), start = Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1) / 1000
  const end = Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1) / 1000
  const item = { id: 'si_one', subscription: 'sub_renew', price, quantity: 1, current_period_start: start, current_period_end: end }
  const sub = { id: 'sub_renew', customer: 'cus_test', livemode: false, metadata, status: 'active',
    cancel_at_period_end: true, pause_collection: null as object | null, items: page(item), latest_invoice: 'in_first' }
  const invLine = { invoice: 'in_first', livemode: false, currency: 'usd', amount, quantity: 1, period: { start, end },
    parent: { type: 'subscription_item_details', subscription_item_details: { subscription_item: item.id, subscription: sub.id, proration: false } },
    pricing: { price_details: { price: price.id, product: price.product } } }
  const invoicePayment = { currency: 'usd', invoice: 'in_first', status: 'paid', amount_paid: amount,
    livemode: false, payment: { type: 'payment_intent', payment_intent: intent.id } }
  const invoice = { id: 'in_first', customer: 'cus_test', livemode: false, status: 'paid', billing_reason: 'subscription_create', currency: 'usd',
    subtotal: amount, amount_due: amount, amount_paid: amount, total: amount, amount_remaining: 0, starting_balance: 0,
    post_payment_credit_notes_amount: 0, pre_payment_credit_notes_amount: 0, lines: page(invLine), payments: page(invoicePayment),
    parent: { type: 'subscription_details', subscription_details: { subscription: sub.id, metadata } } }
  const sdk = { checkout: { sessions: { retrieve: jest.fn(async () => session), list: jest.fn(async () => page(session)),
    listLineItems: jest.fn(async () => page(line)) } }, subscriptions: { retrieve: jest.fn(async () => sub) },
    paymentIntents: { retrieve: jest.fn(async () => intent) }, invoices: { retrieve: jest.fn(async () => invoice) },
    charges: { retrieve: jest.fn(async () => charge) } }
  const rpc = jest.fn(async (name: string, args: object): Promise<{ data: string | null; error?: unknown }> => {
    if (!args) throw new Error('Missing RPC arguments')
    if (name === 'settle_direct_license' || name === 'settle_lifetime_launch') return { data: id }
    if (name === 'revoke_direct_license' || name === 'suspend_direct_license') return { data: null }
    throw new Error('Unexpected billing settlement')
  })
  const bound = jest.fn(async (): Promise<{data: { id: string } | null; error?: unknown}> => ({ data: null }))
  const from = jest.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: bound }) }) }))
  const stripe = sdk as unknown as Stripe, supabase = { rpc, from } as unknown as SupabaseClient
  return { session, line, price, charge, sub, item, invoice, invoicePayment, invLine, intent, sdk, rpc, bound, start, end,
    checkout: (evt = event('checkout.session.completed', { id: session.id })) => handleCheckoutSessionCompleted({ event: evt, stripe, supabase }),
    cycle: (evt = event('invoice.paid', invoice)) => handleDirectLifecycle(stripe, supabase, evt),
    reverse: (evt: Stripe.Event) => fenceDirectPaymentReversal(stripe, supabase, evt) }
}

it.each(['1.0', terms.version])('requires Stripe consent, the exact price and a bound slot for agreement %s', async version => {
  const original = process.env.STRIPE_LIFETIME_LAUNCH_PRICES
  try {
    const ids = Object.fromEntries(stages.flatMap((stage,i) => ['founder','business'].map(plan =>
      [`${plan}_${stage.key}`, `price_${plan}${i}`])))
    process.env.STRIPE_LIFETIME_LAUNCH_PRICES = JSON.stringify(ids)
    const h = harness()
    await expect(h.checkout()).rejects.toThrow()
    Object.assign(h.session, { payment_link: null, amount_subtotal: 6900, amount_total: 6900 })
    Object.assign(h.session.metadata, { campaign: 'lifetime_v1', stage: stages[0].key, slot: id, lifetime_terms_version: version })
    Object.assign(h.price, { id: ids.business_super_early_bird, unit_amount: 6900, unit_amount_decimal: '6900' })
    Object.assign(h.line, { amount_subtotal: 6900, amount_total: 6900 })
    Object.assign(h.charge, { amount: 6900, amount_captured: 6900 })
    Object.assign(h.intent, { amount: 6900, amount_received: 6900 })
    await expect(h.checkout()).rejects.toThrow(/consent/)
    Object.assign(h.session, { consent: { terms_of_service: 'accepted' } })
    Object.assign(h.session.metadata, { lifetime_terms_version: 'unknown' })
    await expect(h.checkout()).rejects.toThrow(/consent/)
    Object.assign(h.session.metadata, { lifetime_terms_version: version })
    await expect(h.checkout()).rejects.toThrow(/price/)
    expect(h.rpc).not.toHaveBeenCalled()
    h.price.id = ids.founder_super_early_bird
    await h.checkout()
    expect(h.rpc).toHaveBeenCalledWith('settle_lifetime_launch', expect.objectContaining({
      p_id: id, p_stage: 0, p_price: h.price.id, p_checkout_session_id: h.session.id,
    }))
  } finally {
    if (original === undefined) delete process.env.STRIPE_LIFETIME_LAUNCH_PRICES
    else process.env.STRIPE_LIFETIME_LAUNCH_PRICES = original
  }
})

it.each(skus)('settles verified %s only, using Checkout email, never metadata/presentment', async sku => {
  const h = harness(sku)
  await h.checkout(event('checkout.session.async_payment_succeeded', { id: h.session.id, customer_details: { email: 'wrong@example.test' } }))
  expect(h.rpc).toHaveBeenCalledTimes(1)
  expect(h.rpc).toHaveBeenCalledWith('settle_direct_license', { p_checkout_session_id: h.session.id, p_payment_intent_id: h.intent.id,
    p_email: 'verified@example.test', p_sku: sku, p_invoice_id: h.session.invoice, p_subscription_id: h.session.subscription,
    p_period_start: sku === 'credits_monthly' ? new Date(h.start*1000).toISOString() : null,
    p_period_end: sku === 'credits_monthly' ? new Date(h.end*1000).toISOString() : null, p_observed_at: expect.any(String) })
  expect(mockInvite).toHaveBeenCalledWith(id, 'verified@example.test')
  expect(mockInvite.mock.invocationCallOrder[0]).toBeGreaterThan(h.rpc.mock.invocationCallOrder[0])
})

it.each([
  ['missing price config', (h: ReturnType<typeof harness>) => { delete process.env[key(h.session.metadata.sku)] }],
  ['another price', (h: ReturnType<typeof harness>) => { h.price.id = 'price_other' }],
  ['wrong product', (h: ReturnType<typeof harness>) => { h.price.product = 'prod_untrusted' }],
  ['another customer', (h: ReturnType<typeof harness>) => { h.charge.customer = 'cus_other' }],
  ['missing buyer', (h: ReturnType<typeof harness>) => { h.session.customer_details.email = '' }],
  ['not a Payment Link', (h: ReturnType<typeof harness>) => { h.session.payment_link = '' }],
  ['unpaid', (h: ReturnType<typeof harness>) => { h.session.payment_status = 'unpaid' }],
  ['foreign mode', (h: ReturnType<typeof harness>) => { h.intent.livemode = true }],
  ['other currency', (h: ReturnType<typeof harness>) => { h.charge.currency = 'eur' }],
  ['partial capture', (h: ReturnType<typeof harness>) => { h.charge.amount_captured-- }],
  ['multiple items', (h: ReturnType<typeof harness>) => { h.sdk.checkout.sessions.listLineItems.mockResolvedValue({ has_more: true, data: [h.line] }) }],
  ['quantity', (h: ReturnType<typeof harness>) => { h.line.quantity++ }],
  ['discount', (h: ReturnType<typeof harness>) => { h.session.total_details.amount_discount++ }],
  ['PI metadata', (h: ReturnType<typeof harness>) => { h.intent.metadata.sku = 'credits_monthly' }],
] as const)('rejects %s before settlement', async (_case, change) => {
  const h = harness()
  change(h)
  await expect(h.checkout()).rejects.toThrow()
  expect(h.rpc).not.toHaveBeenCalled()
  expect(mockInvite).not.toHaveBeenCalled()
})

it('uses the same immutable invoice/PI key across invoice-first, checkout, duplicates and renewal', async () => {
  const h = harness('credits_monthly')
  await h.cycle()
  await h.checkout()
  h.invoice.billing_reason = 'subscription_cycle'
  h.invoice.id = h.sub.latest_invoice = h.invoicePayment.invoice = h.invLine.invoice = 'in_second'
  h.invoicePayment.payment.payment_intent = h.intent.id = h.charge.payment_intent = 'pi_next'
  // Old notification, latest authoritative payment. Customer profile email is never used.
  await expect(h.cycle(event('invoice.payment_succeeded', { ...h.invoice, id: 'in_old', status: 'open' }))).resolves.toBe(true)
  expect(h.rpc.mock.calls.map(([, args]) => args)).toEqual(['in_first', 'in_first', 'in_second'].map((invoice, i) => expect.objectContaining({
    p_invoice_id: invoice, p_email: 'verified@example.test', p_payment_intent_id: i < 2 ? 'pi_paid' : 'pi_next',
  })))
})

it.each(['past_due', 'unpaid', 'incomplete', 'paused', 'canceled', 'incomplete_expired'])('suspends or revokes authoritative %s', async status => {
  const h = harness('credits_monthly')
  h.sub.status = status
  await h.cycle(event('customer.subscription.updated', { ...h.sub, status: 'active' }))
  const terminal = ['canceled','incomplete_expired'].includes(status)
  expect(h.rpc).toHaveBeenCalledTimes(1)
  expect(h.rpc).toHaveBeenCalledWith(terminal ? 'revoke_direct_license' : 'suspend_direct_license', expect.objectContaining({ p_subscription_id: h.sub.id }))
  expect(mockInvite).not.toHaveBeenCalled()
})

it.each(['proration', 'wrong period', 'short month', 'unpaid invoice','credit note','partial refund','manual payment', 'price drift', 'paused collection'])('does not grant %s', async reason => {
  const h = harness('credits_monthly')
  if (reason === 'proration') h.invLine.parent.subscription_item_details.proration = true
  if (reason === 'wrong period') h.invLine.period.start++
  if (reason === 'short month') h.item.current_period_end = h.invLine.period.end = h.end - 45000
  if (reason === 'unpaid invoice') h.invoice.status = 'open'
  if (reason === 'credit note') h.invoice.post_payment_credit_notes_amount++
  if (reason === 'partial refund') h.charge.amount_refunded++
  if (reason === 'manual payment') h.invoicePayment.payment.type = 'charge'
  if (reason === 'price drift') h.price.unit_amount++
  if (reason === 'paused collection') h.sub.pause_collection = { behavior: 'void' }
  const result = h.cycle()
  if (['proration','wrong period','short month','manual payment','price drift'].includes(reason)) await expect(result).rejects.toThrow()
  else await expect(result).resolves.toBe(true)
  expect(h.rpc.mock.calls.map(([name]) => name)).toEqual([['credit note','partial refund'].includes(reason) ? 'revoke_direct_license' : 'suspend_direct_license'])
  expect(mockInvite).not.toHaveBeenCalled()
})

it('only invites after confirmed, non-tombstoned settlement and leaves transient failures retryable', async () => {
  const h = harness()
  h.rpc.mockResolvedValueOnce({ data: null, error: {} }).mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: 'unexpected' })
  await expect(h.checkout()).rejects.toThrow('settlement failed')
  await h.checkout()
  await expect(h.checkout()).rejects.toThrow('settlement response')
  expect(mockInvite).not.toHaveBeenCalled()
  mockInvite.mockRejectedValueOnce(new Error('temporary delivery failure'))
  await expect(h.checkout()).rejects.toThrow('delivery failure')
  await h.checkout()
  expect(h.rpc.mock.calls.every(([, args]) => JSON.stringify(args).includes(h.intent.id))).toBe(true)
})

it('a bound subscription with replaced price and removed metadata still processes cancellation; lookup failure never falls through', async () => {
  const h = harness('credits_monthly')
  h.sub.status = 'canceled'
  h.sub.metadata.type = ''
  h.price.product = 'prod_other'
  h.price.id = 'price_other'
  const evt = event('customer.subscription.deleted', h.sub)
  h.bound.mockResolvedValueOnce({ error: {}, data: null })
  await expect(h.cycle(evt)).rejects.toThrow('verify direct subscription binding')
  h.bound.mockResolvedValue({ data: { id } })
  await expect(h.cycle(evt)).resolves.toBe(true)
  expect(h.rpc.mock.calls).toEqual([['revoke_direct_license', { p_checkout_session_id: null, p_payment_intent_id: null, p_subscription_id: h.sub.id }]])
})

it('records PI-only early fences, including a post-payment credit without cash refund', async () => {
  const h = harness('credits_monthly')
  h.charge.disputed = true
  await h.reverse(event('charge.dispute.created', { charge: h.charge.id, payment_intent: 'pi_wrong' }))
  h.charge.disputed = false
  h.charge.amount_refunded = 1
  await h.reverse(event('refund.updated', { status: 'pending', charge: h.charge.id }))
  h.invoice.post_payment_credit_notes_amount++
  await h.reverse(event('credit_note.created', { invoice: h.invoice.id, type: 'post_payment', amount: 1, status: 'issued' }))
  expect(h.rpc.mock.calls).toEqual(Array(3).fill(['revoke_direct_license', {
    p_checkout_session_id: null, p_subscription_id: null, p_payment_intent_id: h.intent.id }]))
  expect(mockInvite).not.toHaveBeenCalled()
})

it('does not use connected account notifications, unrelated billing metadata, or unsigned event payment state to grant', async () => {
  const h = harness('credits_monthly')
  const evt = event('checkout.session.completed', { id: h.session.id })
  evt.account = 'acct_not_platform'
  await expect(h.checkout(evt)).rejects.toThrow('platform')
  await expect(h.cycle(event('invoice.paid', { id: 'in_ordinary' }))).resolves.toBe(false)
  h.session.payment_status = 'unpaid'
  await expect(h.checkout(event('checkout.session.completed', { id: h.session.id, payment_status: 'paid' }))).rejects.toThrow()
  expect(h.rpc).not.toHaveBeenCalled()
})