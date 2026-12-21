import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Purchase } from './direct-license-evidence'

export type LicenseDb = Pick<SupabaseClient, 'rpc' | 'from'>

export async function boundSubscription(db: LicenseDb, subId: string) {
  const { data, error } = await db.from('stripe_direct_licenses').select('id').eq('subscription_id', subId).maybeSingle()
  if (error) throw new Error('Could not verify direct subscription binding')
  return !!data?.id
}

export async function settleLicense(db: LicenseDb, purchase: Purchase, intentId: string, observedAt: string,
  period?: { sub: string; invoice: string; start: number; end: number }) {
  const { data, error } = purchase.launch ? await db.rpc('settle_lifetime_launch', {
    p_id: purchase.launch.id, p_stage: purchase.launch.stage, p_price: purchase.launch.price,
    p_sku: purchase.sku, p_email: purchase.email, p_checkout_session_id: purchase.sessionId,
    p_payment_intent_id: intentId, p_observed_at: observedAt,
  }) : await db.rpc('settle_direct_license', {
    p_sku: purchase.sku, p_email: purchase.email, p_checkout_session_id: purchase.sessionId,
    p_subscription_id: period?.sub ?? null, p_payment_intent_id: intentId, p_invoice_id: period?.invoice ?? null,
    p_period_start: period ? new Date(period.start * 1000).toISOString() : null,
    p_period_end: period ? new Date(period.end * 1000).toISOString() : null, p_observed_at: observedAt,
  })
  if (error) throw new Error('Direct license settlement failed')
  if (data === null) return // SQL fences reversed, suspended, stale and expired observations.
  if (typeof data !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data)) {
    throw new Error('Invalid direct license settlement response')
  }
  // The service owns durable delivery on replay, including invoice-first delivery.
  const { deliverDirectLicenseInvite } = await import('@/lib/licenses/direct-license-invite.server')
  await deliverDirectLicenseInvite(data, purchase.email)
}

export async function revokeLicense(db: LicenseDb, key: { intent: string } | { sub: string }) {
  const { error } = await db.rpc('revoke_direct_license', { p_checkout_session_id: null,
    p_subscription_id: 'sub' in key ? key.sub : null, p_payment_intent_id: 'intent' in key ? key.intent : null })
  if (error) throw new Error('Could not fence reversed direct license')
}

export async function suspendLicense(db: LicenseDb, sub: string, observedAt: string) {
  const { error } = await db.rpc('suspend_direct_license', { p_subscription_id: sub, p_observed_at: observedAt })
  if (error) throw new Error('Could not suspend direct license')
}