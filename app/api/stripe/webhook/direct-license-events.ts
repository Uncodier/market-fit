import 'server-only'
import type Stripe from 'stripe'
import { platformEvent, requireProof, verifiedPayment, verifyLicenseCheckout } from './direct-license-evidence'
import { stripeObjectId as id } from './subscription-billing'
import { boundSubscription, revokeLicense, settleLicense, type LicenseDb } from './direct-license-storage'
import { reconcileDirectSubscription } from './direct-license-subscription'

export async function processDirectCheckout(stripe: Stripe, db: LicenseDb, session: Stripe.Checkout.Session,
  event: Stripe.Event, observedAt: string) {
  requireProof(platformEvent(event) && session.id === id(event.data.object) && session.livemode === event.livemode,
    'Checkout platform or mode mismatch')
  if (session.mode === 'subscription') {
    const subId = id(session.subscription)
    requireProof(subId && session.metadata?.sku === 'credits_monthly', 'invalid monthly Checkout')
    await reconcileDirectSubscription(stripe, db, subId, event.livemode, observedAt, session)
  } else {
    const purchase = await verifyLicenseCheckout(stripe, session, event.livemode)
    const intent = id(session.payment_intent)
    requireProof(intent && !session.subscription, 'missing one-time payment')
    if (!await verifiedPayment(stripe, intent, purchase, event.livemode)) {
      await revokeLicense(db, { intent })
      // A captured checkout reversed before delivery still consumed its spot.
      // The terminal payment fence prevents a grant or an invitation on replay.
      if (!purchase.launch) return
    }
    await settleLicense(db, purchase, intent, observedAt)
  }
}

function candidatePrice(price: unknown, product: unknown) {
  const configured = process.env.STRIPE_CREDITS_MONTHLY_PRICE_ID
  return id(product) === 'prod_makinari_credits_monthly' || (!!configured && id(price) === configured)
}

/** Use hints only to route. Re-read all evidence, including the latest invoice.
 * A delayed invoice.paid cannot restore an expired, suspended or refunded term. */
export async function handleDirectLifecycle(stripe: Stripe, db: LicenseDb, event: Stripe.Event): Promise<boolean> {
  let subscriptionId: string | null
  let candidate: boolean
  if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
    'customer.subscription.paused', 'customer.subscription.resumed'].includes(event.type)) {
    const sub = event.data.object as Stripe.Subscription
    candidate = sub.metadata?.type === 'direct_license' || !!sub.items?.data?.some(i => candidatePrice(i.price?.id, i.price?.product))
    subscriptionId = sub.id
  } else if (['invoice.paid', 'invoice.payment_succeeded', 'invoice.payment_failed'].includes(event.type)) {
    const invoice = event.data.object as Stripe.Invoice & { subscription?: string; subscription_details?: { metadata?: Stripe.Metadata } }
    const details = invoice.parent?.subscription_details
    candidate = details?.metadata?.type === 'direct_license' || invoice.subscription_details?.metadata?.type === 'direct_license' ||
      !!invoice.lines?.data?.some(line => candidatePrice(line.pricing?.price_details?.price, line.pricing?.price_details?.product))
    subscriptionId = id(details?.subscription ?? invoice.subscription)
  } else return false
  // Price and metadata can both be changed by a Stripe Dashboard operator.
  // A bound subscription must never fall through to the site billing pipeline.
  if (!candidate && (!subscriptionId || !platformEvent(event) || !await boundSubscription(db, subscriptionId))) return false
  requireProof(platformEvent(event) && subscriptionId, 'invalid subscription notification')
  await reconcileDirectSubscription(stripe, db, subscriptionId, event.livemode, new Date().toISOString())
  return true
}

/** PI tombstones are independent of checkout arrival/metadata/catalog changes.
 * They never credit or debit a sale. Non-license accounting must still run. */
export async function fenceDirectPaymentReversal(stripe: Stripe, db: LicenseDb, event: Stripe.Event) {
  if (!platformEvent(event)) return
  let chargeId: string | null
  if (event.type === 'charge.refunded') chargeId = id(event.data.object)
  else if (event.type === 'charge.dispute.created') chargeId = id((event.data.object as Stripe.Dispute).charge)
  else if (['refund.created','refund.updated','refund.failed','charge.refund.updated'].includes(event.type)) {
    chargeId = id((event.data.object as Stripe.Refund).charge)
  } else if (event.type === 'credit_note.created') {
    const note = event.data.object as Stripe.CreditNote
    if (note.status !== 'issued' || !(note.post_payment_amount > 0 || note.type === 'post_payment' && note.amount > 0)) return
    const invoiceId = id(note.invoice)
    requireProof(invoiceId, 'unknown credited invoice')
    const invoice = await stripe.invoices.retrieve(invoiceId, { expand: ['payments'] })
    requireProof(invoice.id === invoiceId && invoice.livemode === event.livemode, 'credited invoice mismatch')
    if (!(invoice.post_payment_credit_notes_amount > 0)) return
    // An invoice with multiple/ambiguous payments is never eligible for these licenses.
    if (invoice.payments?.has_more !== false || invoice.payments.data.length !== 1) return
    const payment = invoice.payments.data[0], intent = id(payment.payment.payment_intent)
    if (payment.payment.type === 'payment_intent' && intent && id(payment.invoice) === invoiceId &&
      payment.status === 'paid' && payment.livemode === event.livemode) await revokeLicense(db, { intent })
    return
  } else return
  requireProof(chargeId, 'unknown reversed charge')
  const charge = await stripe.charges.retrieve(chargeId)
  requireProof(charge.id === chargeId && charge.livemode === event.livemode, 'reversed charge mismatch')
  const intent = id(charge.payment_intent)
  if (intent && (charge.disputed || charge.amount_refunded > 0 || charge.refunded)) await revokeLicense(db, { intent })
}