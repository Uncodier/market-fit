import 'server-only'
import type Stripe from 'stripe'
import { stripeObjectId as id } from './subscription-billing'
import { exactOne, licenseSku, priceAmount, requireProof, verifiedPayment, verifyLicenseCheckout } from './direct-license-evidence'
import { boundSubscription, revokeLicense, settleLicense, suspendLicense, type LicenseDb } from './direct-license-storage'

/** Verify a full calendar month, including short-month clamping/restored anchors. */
function fullMonth(start: number, end: number) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start) return false
  const date = new Date(start * 1000), day = date.getUTCDate()
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  const lastDay = date.getUTCDate()
  date.setUTCMonth(date.getUTCMonth() + 2, 0)
  const lastNext = date.getUTCDate()
  for (let anchor = day; anchor <= (day === lastDay ? 31 : day); anchor++) {
    date.setUTCDate(Math.min(anchor, lastNext))
    if (date.getTime() === end * 1000) return true
  }
  return false
}

function matchingItem(sub: Stripe.Subscription, live: boolean) {
  requireProof(licenseSku(sub.metadata) === 'credits_monthly', 'subscription metadata mismatch')
  const item = exactOne(sub.items, 'subscription item')
  requireProof(item.quantity === 1 && item.subscription === sub.id && !sub.transfer_data && !sub.on_behalf_of,
    'unverified subscription item')
  priceAmount(item.price, 'credits_monthly', live)
  return item
}

function verifyInvoice(invoice: Stripe.Invoice, sub: Stripe.Subscription, item: Stripe.SubscriptionItem, live: boolean) {
  const amount = 1000, customer = id(sub.customer)
  requireProof(invoice.livemode === live && customer && id(invoice.customer) === customer &&
    invoice.parent?.type === 'subscription_details' && id(invoice.parent.subscription_details?.subscription) === sub.id &&
    ['subscription_create', 'subscription_cycle'].includes(invoice.billing_reason ?? '') &&
    invoice.currency === 'usd' && invoice.status === 'paid' && invoice.amount_paid === amount &&
    invoice.amount_due === amount && invoice.subtotal === amount && invoice.total === amount && invoice.amount_remaining === 0 &&
    invoice.pre_payment_credit_notes_amount === 0 && invoice.starting_balance === 0 &&
    !invoice.total_discount_amounts?.some(d => d.amount !== 0) && !invoice.total_taxes?.some(t => t.amount !== 0), 'unverified monthly invoice')
  const line = exactOne(invoice.lines, 'invoice line')
  const details = line.parent?.subscription_item_details
  const { start, end } = line.period
  requireProof(line.invoice === invoice.id && line.livemode === live && line.currency === 'usd' && line.amount === amount &&
    line.quantity === 1 && line.pricing?.price_details?.price === item.price.id &&
    line.pricing.price_details.product === 'prod_makinari_credits_monthly' &&
    details?.subscription_item === item.id && details.subscription === sub.id && details.proration === false &&
    line.parent?.type === 'subscription_item_details' && item.current_period_start === start && item.current_period_end === end &&
    fullMonth(start, end), 'unverified paid service period')
  const payment = exactOne(invoice.payments, 'invoice payment')
  const intent = id(payment.payment.payment_intent)
  requireProof(payment.livemode === live && payment.payment.type === 'payment_intent' && intent &&
    id(payment.invoice) === invoice.id && payment.currency === 'usd' && payment.status === 'paid' &&
    payment.amount_paid === amount, 'unverified invoice payment')
  return { intent, start, end }
}

/** All callers have authenticated the platform webhook, not a purchaser/browser. */
export async function reconcileDirectSubscription(stripe: Stripe, db: LicenseDb, subId: string, live: boolean,
  observedAt: string, checkout?: Stripe.Checkout.Session) {
  const sub = await stripe.subscriptions.retrieve(subId)
  requireProof(sub.id === subId && sub.livemode === live, 'subscription identity mismatch')
  // Signed routing hints alone cannot revoke an unrelated subscription. The
  // ledger is also authoritative when metadata or items have since changed.
  if (sub.metadata?.type !== 'direct_license') {
    requireProof(await boundSubscription(db, sub.id), 'unrecognized direct subscription')
  }
  if (sub.status === 'canceled' || sub.status === 'incomplete_expired') return revokeLicense(db, { sub: sub.id })
  if (sub.status !== 'active' || sub.pause_collection || sub.ended_at) return suspendLicense(db, sub.id, observedAt)

  // Bad/missing catalog, item changes, or metadata changes cannot leave an
  // existing binding active. Do not convert a provider/network outage to a grant.
  let item: Stripe.SubscriptionItem
  try { item = matchingItem(sub, live) } catch (error) {
    await suspendLicense(db, sub.id, observedAt)
    throw error
  }
  const invoiceId = id(sub.latest_invoice)
  requireProof(invoiceId, 'missing latest subscription invoice')
  const invoice = await stripe.invoices.retrieve(invoiceId, { expand: ['payments'] })
  requireProof(invoice.id === invoiceId && invoice.livemode === live && id(invoice.customer) === id(sub.customer) &&
    id(invoice.parent?.subscription_details?.subscription) === sub.id, 'unbound latest invoice')
  if (invoice.status !== 'paid') return suspendLicense(db, sub.id, observedAt)
  let payment: ReturnType<typeof verifyInvoice>
  try { payment = verifyInvoice(invoice, sub, item, live) } catch (error) {
    await suspendLicense(db, sub.id, observedAt)
    throw error
  }
  if (invoice.post_payment_credit_notes_amount > 0) return revokeLicense(db, { intent: payment.intent })
  requireProof(invoice.post_payment_credit_notes_amount === 0, 'unknown invoice reversal state')
  const session = checkout ?? exactOne(await stripe.checkout.sessions.list({ subscription: sub.id, limit: 2 }), 'original Checkout')
  const purchase = await verifyLicenseCheckout(stripe, session, live)
  requireProof(purchase.sku === 'credits_monthly' && purchase.customer === id(sub.customer) && id(session.subscription) === sub.id &&
    (invoice.billing_reason !== 'subscription_create' || id(session.invoice) === invoice.id), 'subscription Checkout mismatch')
  if (!await verifiedPayment(stripe, payment.intent, purchase, live)) return revokeLicense(db, { intent: payment.intent })
  await settleLicense(db, purchase, payment.intent, observedAt, { sub: sub.id, invoice: invoice.id, start: payment.start, end: payment.end })
}