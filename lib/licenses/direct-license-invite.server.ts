import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { createServiceApiClient } from '@/lib/supabase/server-client'

const id = z.string().uuid()
// Same mailbox contract as verified Checkout, without coercing aliases or
// applying a provider-specific ASCII-only signup policy to paid evidence.
const mailbox = z.string().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).refine(address =>
  !Array.from(address).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
const failure = () => new Error('License invitation requires follow-up')
const service = () => createServiceApiClient(null, { access: 'system', requestTimeoutMs: 8_000 })
type Service = Awaited<ReturnType<typeof service>>

function invitationDestination() {
  // This operator-configured origin is shared with Payment Link provisioning.
  // Never use webhook metadata, a caller's Host, or any part of the receipt.
  const value = process.env.DIRECT_LICENSE_APP_ORIGIN || ''
  const url = new URL(value)
  if (url.origin !== value || (url.protocol !== 'https:' &&
    !(process.env.NODE_ENV !== 'production' && value === 'http://localhost:3000'))) throw failure()
  return `${url.origin}/licenses`
}

const claimSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('done') }), z.object({ action: z.literal('wait') }), z.object({ action: z.literal('review') }),
  z.object({ action: z.literal('send'), email: mailbox, attempt_id: id }),
])

async function offerInvite(db: Service, licenseId: string, expectedEmail: string | null) {
  // Check configuration before recording the irreversible dispatch boundary.
  const redirectTo = invitationDestination()
  const attemptId = randomUUID()
  const { data, error } = await db.rpc('claim_direct_license_invite', {
    p_license_id: licenseId, p_expected_email: expectedEmail, p_attempt_id: attemptId,
  })
  if (error) throw failure()
  const claim = claimSchema.parse(data)
  if (claim.action === 'done') return
  if (claim.action !== 'send' || claim.attempt_id !== attemptId ||
      (expectedEmail !== null && expectedEmail !== claim.email)) throw failure()

  let result: 'accepted' | 'retry' | 'review' = 'review'
  try {
    // No team/role/site metadata, payment ID, claim token or password. Auth
    // alone issues the confirmation credential and sends it to its recipient.
    const invite = await db.auth.admin.inviteUserByEmail(claim.email, { redirectTo })
    if (!invite.error && invite.data.user?.email?.toLowerCase() === claim.email && invite.data.user.invited_at) {
      result = 'accepted'
    } else if (invite.error && [
      'over_email_send_rate_limit', 'over_request_rate_limit', 'signup_disabled', 'not_admin',
      'email_provider_disabled', 'email_address_not_authorized', 'user_already_exists', 'email_exists',
    ].includes(invite.error.code || '')) {
      // Definitive rejection *before* sending. Includes a registration race;
      // retry goes through SQL and checks Auth again, never creates a fallback account.
      result = 'retry'
    }
  } catch { /* Timeout, hook failure and other uncertain outcomes are not safe to resend. */ }
  const finished = await db.rpc('finish_direct_license_invite', {
    p_license_id: licenseId, p_attempt_id: attemptId, p_result: result,
  })
  if (finished.error || finished.data !== true || result !== 'accepted') throw failure()
}

/** Called only after verified Stripe settlement commits; never from a buyer-facing endpoint. */
export async function deliverDirectLicenseInvite(licenseId: string, checkoutEmail: string): Promise<void> {
  try {
    id.parse(licenseId)
    const email = mailbox.parse(checkoutEmail.trim().toLowerCase())
    await offerInvite(service(), licenseId, email)
  } catch { throw failure() } // Webhook failures may be logged and journaled; discard all SDK/config details.
}

/** Server-to-server recovery only. No caller-selected ID/address/origin. */
export async function recoverDirectLicenseInvites(): Promise<void> {
  try {
    const db = service()
    const { data, error } = await db.rpc('due_direct_license_invites')
    if (error) throw failure()
    const rows = z.array(z.object({ license_id: id })).max(5).parse(data)
    const outcomes = await Promise.allSettled(rows.map(row => offerInvite(db, row.license_id, null)))
    if (outcomes.some(outcome => outcome.status === 'rejected')) throw failure()
  } catch { throw failure() }
}