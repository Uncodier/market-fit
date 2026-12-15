import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase/server'
import { ownershipInvitationPath } from './ownership-invitation-path'

/** Call only after request_site_ownership_transfer approves this email and ID. */
export async function sendOwnershipInvitation(email: string, invitationId: string): Promise<void> {
  try {
    const address = z.string().trim().email().max(254).parse(email).toLowerCase()
    const id = z.string().uuid().parse(invitationId)
    const origin = new URL(process.env.NEXT_PUBLIC_APP_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : ''))
    if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === 'localhost')) throw new Error()
    const redirectTo = origin.origin + ownershipInvitationPath(id)

    // Invite also resends to an unconfirmed Auth account. Trust Auth's
    // duplicate result, not a potentially stale profiles row, after confirmation.
    const admin = await createServiceClient(true, { access: 'system' })
    const { error } = await admin.auth.admin.inviteUserByEmail(address, { redirectTo })
    if (!error) return
    if (error.code !== 'email_exists' && error.code !== 'user_already_exists') throw new Error()

    // A sender-side PKCE verifier cannot be used on the recipient's device.
    const mail = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const otp = await mail.auth.signInWithOtp({ email: address, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } })
    if (otp.error) throw new Error()
  } catch {
    throw new Error('Ownership invitation could not be sent')
  }
}