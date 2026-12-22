import Stripe from 'stripe'
import { z } from 'zod'
import terms from '@/config/lifetime-license-terms.json'
import { launchOffer, launchPlan } from '@/lib/licenses/lifetime-launch.server'
import { createServiceApiClient } from '@/lib/supabase/server-client'
import { checkRateLimit, hashRedisKeyPart, rateLimitError } from '@/lib/redis/control-plane'

export async function POST(request: Request, context: { params: Promise<{ plan: string }> }) {
  const { plan } = await context.params
  const origin = process.env.DIRECT_LICENSE_APP_ORIGIN
  const live = process.env.VERCEL_ENV === 'production'
  const key = process.env.STRIPE_SECRET_KEY ?? ''
  const stage = request.headers.get('x-launch-stage') ?? ''
  if (!launchPlan(plan) || !/^[0-4]$/.test(stage) || request.body || !origin ||
    request.headers.get('x-accepted-lifetime-terms') !== terms.version ||
    request.headers.get('origin') !== origin || new URL(request.url).origin !== origin ||
    (live ? origin !== 'https://app.makinari.com' || !/^(sk|rk)_live_/.test(key) :
      origin !== 'http://localhost:3000' || !/^(sk|rk)_test_/.test(key) ||
      !process.env.DIRECT_LICENSE_TEST_DATABASE_ORIGIN ||
      process.env.DIRECT_LICENSE_TEST_DATABASE_ORIGIN !== process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''))) {
    return new Response(null, { status: 403 })
  }
  try {
    // Public guest checkout. No workspace or billing authority is granted here.
    const ip = request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim()
    if (live && !ip) return new Response(null, { status: 403 })
    const limit = await checkRateLimit(`launch:v1:${await hashRedisKeyPart(ip || 'local')}`,
      { limit: 3, windowSeconds: 1800, failureMode: live ? 'closed' : 'open' })
    if (!limit.allowed) return rateLimitError(limit)
    const offer = launchOffer(plan, Number(stage))
    const stripe = new Stripe(key, { apiVersion: '2025-05-28.basil', timeout: 8000, maxNetworkRetries: 1 })
    const db = createServiceApiClient(null, { access: 'system', requestTimeoutMs: 8000 })
    const due = await db.rpc('due_lifetime_launch')
    if (due.error) throw new Error('Inventory unavailable')
    await Promise.all(z.array(z.string()).max(5).parse(due.data).map(async id => {
      const previous = await stripe.checkout.sessions.retrieve(id)
      if (previous.status === 'expired' && previous.livemode === live && previous.metadata?.campaign === 'lifetime_v1') {
        await db.rpc('expire_lifetime_launch', { p_checkout: id })
      }
    }))
    const held = await db.rpc('reserve_lifetime_launch', { p_sku: offer.sku, p_stage: offer.index, p_price: offer.price })
    if (held.error) throw new Error('Could not reserve')
    if (!held.data) return new Response(null, { status: 409 })
    const slot = z.string().uuid().parse(held.data)
    const metadata = { type: 'direct_license', campaign: 'lifetime_v1', sku: offer.sku,
      stage: offer.stage, slot, lifetime_terms_version: terms.version }
    const session = await stripe.checkout.sessions.create({
      mode: 'payment', currency: 'usd', customer_creation: 'always', payment_method_types: ['card'],
      line_items: [{ price: offer.price, quantity: 1 }], allow_promotion_codes: false,
      metadata, payment_intent_data: { metadata }, expires_at: Math.floor(Date.now() / 1000) + 1860,
      success_url: `${origin}/licenses/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/buy/${plan}`, consent_collection: { terms_of_service: 'required' },
      custom_text: {
        terms_of_service_acceptance: { message: `I agree to the [Lifetime License Agreement, version ${terms.version}](${terms.url}).` },
        submit: { message: `${offer.credits} promotional credits per month for the first 12 consecutive months from first activation. Unused credits expire monthly. Moving sites does not restart this period. Only Uncodie Corp may extend it. Access continues for the commercial life of the product. Use your sign-in email, then open Licenses to activate.` },
      },
    }, { idempotencyKey: `launch-v1-${slot}` })
    if (!session.url || new URL(session.url).origin !== 'https://checkout.stripe.com' || session.livemode !== live ||
      session.amount_total !== offer.cents || session.currency !== 'usd' || session.status !== 'open') {
      throw new Error('Checkout mismatch')
    }
    const bound = await db.rpc('bind_lifetime_launch', { p_id: slot, p_checkout: session.id,
      p_deadline: new Date(session.expires_at * 1000).toISOString() })
    if (bound.error || bound.data !== true) throw new Error('Checkout not bound')
    return Response.json({ url: session.url }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return new Response(null, { status: 503 })
  }
}