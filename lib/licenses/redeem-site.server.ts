import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import Stripe from 'stripe'

type Args = { db: Pick<SupabaseClient, 'from' | 'rpc'>; actorId: string; siteId: string; licenseId: string }
const unavailable = () => ({ data: null, error: { code: 'LICENSE_PROVIDER_UNAVAILABLE', message: 'Could not verify site billing' } })
const conflict = () => ({ data: null, error: { code: 'P0001', message: 'DIRECT_LICENSE_SITE_CONFLICT' } })

/** A customer used for credit packs alone must not make a free site ineligible.
 * Hold the same lease used to open ordinary site Checkouts; never expire or
 * cancel another purchase. Ambiguous sessions/schedules/subscriptions require review. */
export async function redeemDirectPurchaseForSite({ db, actorId, siteId, licenseId }: Args) {
  const args = { p_actor_id: actorId, p_license_id: licenseId, p_site_id: siteId }
  const original = await db.rpc('redeem_direct_license', args)
  if (original.error?.code !== 'P0001' || original.error.message !== 'DIRECT_LICENSE_CUSTOMER_REVIEW') return original
  const { data: lease, error } = await db.rpc('claim_site_subscription_checkout', { p_site_id: siteId })
  if (error || lease?.state !== 'claimed' || typeof lease.token !== 'string') return conflict()
  try {
    const binding = await db.from('billing').select('stripe_customer_id,stripe_subscription_id').eq('site_id', siteId).single()
    if (binding.error) return unavailable()
    const customer = binding.data?.stripe_customer_id
    if (typeof customer !== 'string' || !/^cus_[A-Za-z0-9]+$/.test(customer) || binding.data?.stripe_subscription_id) return conflict()
    if (!process.env.STRIPE_SECRET_KEY) return unavailable()
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2025-05-28.basil', timeout: 10_000, maxNetworkRetries: 1 })
    const [account, subscriptions, schedules, checkouts] = await Promise.all([
      stripe.customers.retrieve(customer), stripe.subscriptions.list({ customer, status: 'all', limit: 1 }),
      stripe.subscriptionSchedules.list({ customer, limit: 1 }), stripe.checkout.sessions.list({ customer, limit: 100 }),
    ])
    if (account.deleted || account.id !== customer || account.metadata.site_id !== siteId || subscriptions.has_more ||
        subscriptions.data.length || schedules.has_more || schedules.data.length || checkouts.has_more ||
        checkouts.data.some(s => s.customer !== customer || !['payment','setup','subscription'].includes(s.mode) ||
          (s.mode === 'subscription' && s.status !== 'expired'))) return conflict()
    return await db.rpc('redeem_direct_license_checked', { ...args, p_customer_id: customer, p_checkout_token: lease.token })
  } catch { return unavailable() } finally {
    // Successful settlement consumes the lease; a failed release is time bounded.
    try { await db.rpc('finish_site_subscription_checkout', { p_site_id: siteId, p_token: lease.token }) } catch { /* expires in DB */ }
  }
}