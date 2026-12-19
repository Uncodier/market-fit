import 'server-only'
import Stripe from 'stripe'
import { LicenseAccessError, readOwnedLicense, type requireLicenseAccount } from '@/app/licenses/license-account.server'
import { exactOne, licenseSku, priceAmount } from '@/app/api/stripe/webhook/direct-license-evidence'
import { createServiceClient } from '@/lib/supabase/server'

type Account = Awaited<ReturnType<typeof requireLicenseAccount>>
const unavailable = () => new LicenseAccessError(404, 'This monthly license is not available to this account.')
const needsReview = () => new LicenseAccessError(409, 'Renewal cannot be changed here. Contact billing support for this subscription.')

async function requireMonthlyPurchase({ db }: Account, licenseId: string) {
  const license = await readOwnedLicense(db, licenseId)
  if (license?.id !== licenseId || license.sku !== 'credits_monthly' || license.status === 'revoked') throw unavailable()
}

function renewalScheduled(sub: Stripe.Subscription, expectedId: string, customer: string, live: boolean) {
  if (sub.id !== expectedId || sub.customer !== customer || sub.livemode !== live || sub.schedule || sub.pending_update ||
      sub.application || sub.transfer_data || sub.on_behalf_of || licenseSku(sub.metadata) !== 'credits_monthly') throw needsReview()
  const item = exactOne(sub.items, 'subscription item')
  if (item.quantity !== 1 || item.subscription !== sub.id) throw needsReview()
  priceAmount(item.price, 'credits_monthly', live)

  if (sub.status === 'canceled' || sub.status === 'incomplete_expired' || sub.ended_at) {
    throw new LicenseAccessError(409, 'This subscription has already ended.')
  }
  if (!['active', 'past_due', 'unpaid'].includes(sub.status) || typeof sub.cancel_at_period_end !== 'boolean' ||
      !Number.isSafeInteger(item.current_period_end) || item.current_period_end <= 0) throw needsReview()
  // Never replace an operator's custom cancellation date (which could extend service).
  if (sub.cancel_at !== null && sub.cancel_at !== item.current_period_end) throw needsReview()
  return sub.cancel_at_period_end || sub.cancel_at === item.current_period_end
}

/** Stop renewal of this purchase only. No portal, customer updates or local entitlement writes. */
export async function stopPurchaserRenewal(account: Account, licenseId: string) {
  await requireMonthlyPurchase(account, licenseId)
  // Account billing is independent of any workspace/location. Only a verified
  // purchaser may resolve the private Stripe binding; neither ID comes from the caller.
  const admin = await createServiceClient(true, { access: 'system' })
  const { data: row, error } = await admin.from('stripe_direct_licenses')
    .select('id,sku,status,purchaser_user_id,checkout_session_id,subscription_id').eq('id', licenseId).maybeSingle()
  if (error) throw new Error('Purchase binding unavailable')
  if (row?.id !== licenseId || row.sku !== 'credits_monthly' || !['active', 'suspended'].includes(row.status) ||
      (row.purchaser_user_id !== null && row.purchaser_user_id !== account.actorId)) throw unavailable()
  const sessionId = row.checkout_session_id, subId = row.subscription_id
  if (typeof sessionId !== 'string' || !/^cs_(test_|live_)?[A-Za-z0-9]+$/.test(sessionId) ||
      typeof subId !== 'string' || !/^sub_[A-Za-z0-9]+$/.test(subId)) throw needsReview()

  const key = process.env.STRIPE_SECRET_KEY
  if (!key) throw new Error('Stripe is unavailable')
  const stripe = new Stripe(key, { apiVersion: '2025-05-28.basil', timeout: 10_000, maxNetworkRetries: 1 })
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['subscription'] })
  const sub = session.subscription, customer = session.customer
  const live = (process.env.VERCEL_ENV ?? process.env.NODE_ENV) === 'production'
  if (session.id !== sessionId || session.livemode !== live || session.mode !== 'subscription' || session.status !== 'complete' ||
      session.payment_status !== 'paid' || !session.payment_link || licenseSku(session.metadata) !== 'credits_monthly' ||
      typeof customer !== 'string' || !/^cus_[A-Za-z0-9]+$/.test(customer) || !sub || typeof sub === 'string') throw needsReview()

  const scheduled = renewalScheduled(sub, subId, customer, live)
  // Stripe reads may take time. Recheck pending-email/pinned-account authority
  // using Auth + the current ledger, never the email on the Checkout or Customer.
  await requireMonthlyPurchase(account, licenseId)
  if (scheduled) return

  // Boolean setter, never a toggle or immediate DELETE. A repeated request
  // reconciles live state, including an ambiguous timeout after a successful write.
  const updated = await stripe.subscriptions.update(subId, { cancel_at_period_end: true })
  if (!renewalScheduled(updated, subId, customer, live)) throw new Error('Stripe did not confirm cancellation')
}