import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createUserSupabase } from '@/lib/auth/site-member-request'
import { readOwnerAction } from '@/lib/sites/confirm-owner-request'

const input = z.object({ invitationId: z.string().uuid() }).strict()
const unavailable = 'This invitation cannot be accepted. Check the account and ask the owner to review the transfer.'
const failure = (status: number, error: string) => NextResponse.json({ success: false, error }, { status })

async function resolveInvitation(id: string, preview: boolean) {
  try {
    const client = await createUserSupabase()
    const { data: { user }, error } = await client.auth.getUser()
    if (error || !user) return failure(401, 'Sign in to accept this invitation.')
    if (!user.email || !user.email_confirmed_at) return failure(403, 'A verified email address is required.')

    // The RPC binds the pending invitation to the verified Auth identity and
    // checks its issuer, site, expiry and single-use state in one transaction.
    const result = await client.rpc(preview ? 'read_site_ownership_invitation' : 'accept_site_ownership_transfer', { p_invitation_id: id })
    if (result.error && ['P0002', '22023', '23514', '23505', '42501'].includes(result.error.code)) return failure(409, unavailable)
    if (result.error) throw new Error()
    if (preview) {
      if (typeof result.data !== 'string' || !result.data.trim()) return failure(409, unavailable)
      return NextResponse.json({ siteName: result.data, email: user.email }, { headers: { 'Cache-Control': 'private, no-store' } })
    }
    if (!z.string().uuid().safeParse(result.data).success) throw new Error()
    return NextResponse.json({ success: true, siteId: result.data })
  } catch {
    return failure(503, 'Unable to confirm acceptance. Check your projects before retrying.')
  }
}

export async function GET(request: Request) {
  const parsed = input.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return failure(400, 'Invalid invitation link.')
  return resolveInvitation(parsed.data.invitationId, true)
}

export async function POST(request: Request) {
  const parsed = await readOwnerAction(request, input)
  if (parsed instanceof Response) return parsed
  return resolveInvitation(parsed.invitationId, false)
}