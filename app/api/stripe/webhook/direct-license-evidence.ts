import 'server-only'
import type Stripe from 'stripe'
import { stripeObjectId as id } from './subscription-billing'
import { launchOffer } from '@/lib/licenses/lifetime-launch.server'
import terms from '@/config/lifetime-license-terms.json'
import { stages } from '@/config/lifetime-launch.json'

const priceKeys = {
  engine_lifetime: 'STRIPE_ENGINE_LIFETIME_PRICE_ID',
  foundry_lifetime: 'STRIPE_FOUNDRY_LIFETIME_PRICE_ID',
  credits_monthly: 'STRIPE_CREDITS_MONTHLY_PRICE_ID',
} as const
export type LicenseSku = keyof typeof priceKeys

export function requireProof(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Direct license: ${message}`)
}

export function exactOne<T>(page: { has_more: boolean; data: T[] } | undefined | null, name: string) {
  requireProof(page?.has_more === false && page.data.length === 1, `expected exactly one ${name}`)
  return page.data[0]
}

export function platformEvent(event: Stripe.Event) {
  const production = (process.env.VERCEL_ENV ?? process.env.NODE_ENV) === 'production'
  if (event.account || event.context || typeof event.livemode !== 'boolean') return false
  if (event.livemode) return true
  // A local/preview web process can still point to the shared database. Scope
  // test fulfillment to one explicitly approved disposable Supabase origin.
  if (production) return false
  try {
    const target = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
    return target.origin === process.env.DIRECT_LICENSE_TEST_DATABASE_ORIGIN &&
      (target.protocol === 'https:' || (target.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(target.hostname))) &&
      !['db.makinari.com', 'rnjgeloamtszdjplmqxy.supabase.co'].includes(target.hostname)
  } catch { return false }
}

export function licenseSku(meta: Stripe.Metadata | null | undefined): LicenseSku {
  requireProof(meta?.type === 'direct_license' && Object.hasOwn(priceKeys, meta.sku), 'invalid license metadata')
  return meta.sku as LicenseSku
}

export function priceAmount(price: Stripe.Price | null, sku: LicenseSku, live: boolean, offer?: ReturnType<typeof launchOffer>) {
  const configured = offer?.price ?? process.env[priceKeys[sku]]
  if (offer) requireProof(offer.sku === sku && price?.unit_amount === offer.cents, 'invalid launch price')
  requireProof(configured && /^price_[A-Za-z0-9]+$/.test(configured) && price?.id === configured &&
    id(price.product) === `prod_makinari_${sku}` && price.livemode === live && price.currency === 'usd' &&
    price.billing_scheme === 'per_unit' && !price.custom_unit_amount && !price.transform_quantity &&
    price.unit_amount !== null && Number.isSafeInteger(price.unit_amount) && price.unit_amount > 0 &&
    Number(price.unit_amount_decimal) === price.unit_amount, 'unverified product or price')
  requireProof(sku === 'credits_monthly' ? price.type === 'recurring' && price.unit_amount === 1000 &&
    price.recurring?.interval === 'month' && price.recurring.interval_count === 1 && price.recurring.usage_type === 'licensed' :
    price.type === 'one_time' && price.recurring === null, 'incorrect price duration')
  return price.unit_amount
}

export async function verifyLicenseCheckout(stripe: Stripe, session: Stripe.Checkout.Session, live: boolean) {
  const sku = licenseSku(session.metadata)
  const customer = id(session.customer)
  const meta = session.metadata
  const campaign = meta?.campaign === 'lifetime_v1'
  const offer = campaign ? launchOffer(sku === 'engine_lifetime' ? 'founder' : 'business',
    stages.findIndex(s => s.key === meta.stage)) : undefined
  // Bound sessions and delayed Stripe events may predate the 1.1 agreement.
  if (campaign) requireProof(session.payment_link === null && session.consent?.terms_of_service === 'accepted' &&
    (meta.lifetime_terms_version === terms.version || meta.lifetime_terms_version === '1.0') &&
    /^[a-f0-9-]{36}$/.test(meta.slot), 'invalid launch consent or slot')
  else requireProof(!meta?.campaign && !!id(session.payment_link) &&
    !(sku !== 'credits_monthly' && process.env.STRIPE_LIFETIME_LAUNCH_PRICES), 'expected authorized Payment Link')
  requireProof(session.livemode === live && session.status === 'complete' && session.payment_status === 'paid' &&
    customer && session.mode === (sku === 'credits_monthly' ? 'subscription' : 'payment') &&
    session.currency === 'usd', 'expected paid platform Checkout')
  // Only the email Stripe actually collected at Checkout. Customer, metadata,
  // client_reference_id and the browser redirect cannot change this identity.
  const email = session.customer_details?.email?.trim().toLowerCase()
  requireProof(email && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
    !Array.from(email).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127), 'invalid Checkout email')
  const line = exactOne(await stripe.checkout.sessions.listLineItems(session.id, { limit: 2 }), 'Checkout line')
  const amount = priceAmount(line.price, sku, live, offer)
  requireProof(line.quantity === 1 && line.currency === 'usd' && line.amount_discount === 0 && line.amount_tax === 0 &&
    line.amount_subtotal === amount && line.amount_total === amount && session.amount_subtotal === amount &&
    session.amount_total === amount && session.total_details?.amount_discount === 0 &&
    session.total_details.amount_tax === 0 && !session.total_details.amount_shipping, 'unverified Checkout amount')
  return { sku, email, customer, amount, sessionId: session.id,
    ...(offer && meta ? { launch: { id: meta.slot, stage: offer.index, price: offer.price } } : {}) }
}

export type Purchase = Awaited<ReturnType<typeof verifyLicenseCheckout>>

/** Reject partial captures, reversed charges, other customers, and out-of-band money. */
export async function verifiedPayment(stripe: Stripe, intentId: string, purchase: Purchase, live: boolean) {
  const intent = await stripe.paymentIntents.retrieve(intentId, { expand: ['latest_charge'] })
  const charge = intent.latest_charge
  const { amount, customer, sku } = purchase
  requireProof(intent.id === intentId && intent.livemode === live && intent.status === 'succeeded' &&
    intent.amount === amount && intent.amount_received === amount && intent.currency === 'usd' &&
    id(intent.customer) === customer && !intent.transfer_data && !intent.on_behalf_of &&
    charge && typeof charge !== 'string' && id(charge.payment_intent) === intentId && id(charge.customer) === customer &&
    charge.livemode === live && charge.currency === 'usd' && charge.status === 'succeeded' && charge.paid === true &&
    charge.captured === true && charge.amount === amount && charge.amount_captured === amount &&
    !charge.transfer_data && !charge.on_behalf_of, 'unverified captured payment')
  if (sku !== 'credits_monthly') requireProof(licenseSku(intent.metadata) === sku, 'PaymentIntent SKU mismatch')
  requireProof(typeof charge.disputed === 'boolean' && typeof charge.refunded === 'boolean' &&
    Number.isSafeInteger(charge.amount_refunded) && charge.amount_refunded >= 0 && charge.amount_refunded <= amount,
    'unknown charge reversal state')
  return !charge.disputed && !charge.refunded && charge.amount_refunded === 0
}