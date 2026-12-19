import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createHash } from 'node:crypto'
import { requireStripeSiteAccess } from '@/lib/auth/api-stripe-access'
import { resolveCheckoutUrls } from '@/app/api/stripe/checkout/checkout-url-security'
import { SubscriptionRequestError, parseBillingInterval, parseAddonsCount, resolveSubscriptionCheckoutPrices } from '@/lib/subscription-pricing.server'
import { existingSubscriptionFlow } from './subscription-update'
import { prepareSubscriptionCheckout } from './checkout-session'
import { SubscriptionPaidThroughError } from './replacement-boundary'
import { createServiceApiClient } from '@/lib/supabase/server-client'
import { getRequiredAddons } from '@/lib/billing-limits'
import type { Site, SiteSettings } from '@/app/context/site-types'

function settingsField(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) } catch { throw new SubscriptionRequestError('Account connections require billing support', 409) }
}

export async function POST(request: NextRequest) {
  let lease: { siteId: string; token: string; client: ReturnType<typeof createServiceApiClient> } | undefined
  let safeRelease = true
  let writeDeadline = 0
  const beforeProviderWrite = () => {
    // Leave a full SDK timeout inside the lease even after a delayed DB response.
    if (Date.now() >= writeDeadline) throw new SubscriptionRequestError('Subscription checkout expired; retry shortly', 503)
    safeRelease = false
  }
  try {
    let body: Record<string, unknown>
    try {
      const value = await request.json()
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
      body = value
    } catch { throw new SubscriptionRequestError('Invalid JSON request') }
    const { plan, siteId, successUrl, cancelUrl } = body
    if (typeof siteId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(siteId)) {
      throw new SubscriptionRequestError('Invalid site ID')
    }
    const access = await requireStripeSiteAccess(request, siteId)
    if (access.error) return access.error
    if (plan !== 'commission' && plan !== 'engine' && plan !== 'foundry' && plan !== 'enterprise') {
      throw new SubscriptionRequestError('Invalid subscription plan')
    }
    const interval = parseBillingInterval(body.billingInterval)
    const addonsCount = parseAddonsCount(body.addonsCount)
    const urls = resolveCheckoutUrls(request, cancelUrl, successUrl, {})
    if (urls.error !== undefined) throw new SubscriptionRequestError(urls.error)
    if (!process.env.STRIPE_SECRET_KEY) throw new SubscriptionRequestError('Subscription billing is unavailable', 503)
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2025-05-28.basil', timeout: 20_000, maxNetworkRetries: 3,
    })
    const pricing = await resolveSubscriptionCheckoutPrices(stripe, plan, interval, addonsCount)
    // Elevated access is for the site-wide checkout lease and owner-gated
    // paid-through evidence, using the authorized site's own billing binding.
    const service = createServiceApiClient()
    writeDeadline = Date.now() + 4 * 60 * 1000
    const { data: claimed, error: claimError } = await service.rpc('claim_site_subscription_checkout', { p_site_id: siteId })
    if (!claimError && claimed?.state === 'direct_license') {
      throw new SubscriptionRequestError('Manage the direct license in Licenses before starting a site subscription.', 409)
    }
    if (claimError || claimed?.state !== 'claimed' || typeof claimed.token !== 'string') {
      return NextResponse.json({ error: 'Subscription checkout is busy; retry shortly' },
        { status: 503, headers: { 'Retry-After': '300' } })
    }
    lease = { siteId, token: claimed.token, client: service }
    const supabase = access.supabase
    const { data: billing, error: billingReadError } = await supabase.from('billing')
      .select('plan,stripe_customer_id,stripe_subscription_id,direct_license_id').eq('site_id', siteId).maybeSingle()
    if (billingReadError) throw new Error('Billing lookup failed')
    if (billing?.direct_license_id) {
      throw new SubscriptionRequestError('This site already uses a direct license. Manage it in Licenses before starting a site subscription.', 409)
    }
    if (plan === 'commission' && billing?.plan && billing.plan !== 'commission') {
      throw new SubscriptionRequestError('Paid base plan changes require billing support', 409)
    }
    if (plan === 'commission' && addonsCount === 0 && !billing?.stripe_subscription_id) {
      throw new SubscriptionRequestError('Choose at least one add-on to start a subscription')
    }
    let requiredAddons: number | undefined
    if (billing?.stripe_subscription_id) {
      const { data: settings, error: settingsError } = await supabase.from('settings')
        .select('social_media,channels').eq('site_id', siteId).maybeSingle()
      if (settingsError) throw new SubscriptionRequestError('Account connections require billing support', 409)
      const social = settingsField(settings?.social_media ?? [])
      const channels = settingsField(settings?.channels ?? {})
      if (!Array.isArray(social) || !channels || typeof channels !== 'object' || Array.isArray(channels) ||
          !Array.isArray((channels as { connections?: unknown }).connections ?? [])) {
        throw new SubscriptionRequestError('Account connections require billing support', 409)
      }
      requiredAddons = getRequiredAddons({
        billing: { plan } as Site['billing'],
        settings: { social_media: social, channels } as SiteSettings,
      } as Partial<Site>)
      if (addonsCount < requiredAddons) throw new SubscriptionRequestError('Disconnect excess accounts before reducing add-ons', 409)
    }
    let customerId = billing?.stripe_customer_id
    if (!customerId && billing?.stripe_subscription_id) {
      throw new SubscriptionRequestError('Existing subscription customer is unavailable', 409)
    }
    if (!customerId) {
      beforeProviderWrite()
      const customer = await stripe.customers.create({ email: access.userEmail || undefined,
        metadata: { site_id: siteId } }, { idempotencyKey: `subscription-customer-${siteId}` })
      safeRelease = true
      customerId = customer.id
      const { data, error } = await service.rpc('upsert_billing', {
        p_site_id: siteId, p_stripe_customer_id: customerId,
      })
      if (error || data?.success !== true) throw new Error('Billing customer persistence failed')
    }
    const requestWindow = Math.floor(Date.now() / (10 * 60 * 1000))
    const idempotencyKey = createHash('sha256').update(JSON.stringify({ user: access.userId, siteId,
      plan, interval, addonsCount, requestWindow, price: pricing.base?.priceId, addon: pricing.addon?.priceId,
      success: urls.successUrl, cancel: urls.cancelUrl })).digest('hex')
    const existing = await existingSubscriptionFlow({ stripe, customerId, siteId,
      subscriptionId: billing?.stripe_subscription_id, price: pricing.basePrice, plan,
      addonPrice: pricing.addonPrice,
      interval, addonsCount, requiredAddons,
      returnUrl: urls.cancelUrl, successUrl: urls.successUrl, idempotencyKey,
      beforeProviderWrite })
    safeRelease = true
    if (existing) return NextResponse.json(existing)
    if (plan === 'commission' && addonsCount === 0) {
      throw new SubscriptionRequestError('Choose at least one add-on to start a subscription')
    }
    const metadata = { site_id: siteId, plan, billing_interval: interval,
      addons_count: String(addonsCount), type: 'subscription', price_id: pricing.base?.priceId ?? '',
      addon_price_id: addonsCount > 0 ? pricing.addon!.priceId : '' }
    const pending = await prepareSubscriptionCheckout({ stripe, customerId, siteId, metadata,
      subscriptionId: billing?.stripe_subscription_id, isOwner: access.role === 'owner',
      readAttestedPaidThrough: async () => {
        const { data, error } = await service.rpc('stripe_late_renewal_paid_through', {
          p_site_id: siteId, p_customer_id: customerId, p_subscription_id: billing!.stripe_subscription_id,
        })
        if (error) throw new Error('Verified paid-through boundary lookup failed')
        return data
      },
      successUrl: urls.successUrl, cancelUrl: urls.cancelUrl, beforeProviderWrite,
      afterProviderWrite: () => { safeRelease = true } })
    if (pending.existing) return NextResponse.json(pending.existing)
    const checkoutKey = createHash('sha256').update(`${idempotencyKey}:${pending.generation}`).digest('hex')
    beforeProviderWrite()
    const session = await stripe.checkout.sessions.create({
      customer: customerId, payment_method_types: ['card'], mode: 'subscription', allow_promotion_codes: true,
      line_items: pricing.lineItems,
      success_url: urls.successUrl, cancel_url: urls.cancelUrl, metadata, subscription_data: { metadata },
    }, { idempotencyKey: checkoutKey })
    safeRelease = true
    if (session.status !== 'open' || !session.url) {
      throw new SubscriptionRequestError('Subscription checkout is no longer open; refresh billing before retrying', 409)
    }
    return NextResponse.json({ url: session.url, sessionId: session.id })
  } catch (error) {
    if (error instanceof SubscriptionPaidThroughError) {
      return NextResponse.json({ error: error.message, paidThrough: error.paidThrough },
        { status: error.status, headers: { 'Cache-Control': 'private, no-store' } })
    }
    if (error instanceof SubscriptionRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return NextResponse.json({ error: 'Failed to prepare subscription payment; contact billing support' },
      { status: 503, ...(!safeRelease ? { headers: { 'Retry-After': '300' } } : {}) })
  } finally {
    if (lease && safeRelease) {
      try {
        await lease.client.rpc('finish_site_subscription_checkout', { p_site_id: lease.siteId, p_token: lease.token })
      } catch { /* A failed release remains fenced until the short lease expires. */ }
    }
  }
}