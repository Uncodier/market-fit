/** @jest-environment node */
import { GET, POST } from '@/app/api/sites/transfer-ownership/accept/route'
import { GET as confirm } from '@/app/api/auth/confirm/route'
import { GET as oauth } from '@/app/auth/callback/route'
import { sendOwnershipInvitation } from '@/lib/sites/send-ownership-invitation'
import { createUserSupabase } from '@/lib/auth/site-member-request'
import { createServiceClient } from '@/lib/supabase/server'
import { createClient } from '@supabase/supabase-js'

jest.mock('@/lib/auth/site-member-request', () => ({ createUserSupabase: jest.fn() }))
jest.mock('@/lib/supabase/server', () => ({ createServiceClient: jest.fn() }))
jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }))

const id = '5dced1b8-204c-4046-8d79-9d800ec76aaa'
const path = `/auth/ownership-invitation?invitationId=${id}`
const origin = 'https://app.example.invalid'
const email = 'recipient@example.invalid'
const user = { email, email_confirmed_at: '2026-11-01', user_metadata: { invitationType: 'team_invitation' } }
const getUser = jest.fn(), rpc = jest.fn(), verifyOtp = jest.fn(), invite = jest.fn(), otp = jest.fn()
const request = (data: unknown) => new Request(origin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
const preview = () => GET(new Request(`${origin}/api/sites/transfer-ownership/accept?invitationId=${id}`))
const originalOrigin = process.env.NEXT_PUBLIC_APP_URL

beforeEach(() => {
  jest.resetAllMocks()
  process.env.NEXT_PUBLIC_APP_URL = origin
  ;(createServiceClient as jest.Mock).mockResolvedValue({ auth: { admin: { inviteUserByEmail: invite } } })
  ;(createClient as jest.Mock).mockReturnValue({ auth: { signInWithOtp: otp } })
  ;(createUserSupabase as jest.Mock).mockResolvedValue({ auth: { getUser, verifyOtp }, rpc })
  getUser.mockResolvedValue({ data: { user } })
  invite.mockResolvedValue({ error: null }); otp.mockResolvedValue({ error: null })
})
afterAll(() => {
  if (originalOrigin === undefined) delete process.env.NEXT_PUBLIC_APP_URL
  else process.env.NEXT_PUBLIC_APP_URL = originalOrigin
})

test('new and still-unconfirmed recipients use Auth invite/resend with no metadata or caller origin', async () => {
  await sendOwnershipInvitation(email.toUpperCase(), id)
  await sendOwnershipInvitation(email, id)
  expect(invite).toHaveBeenCalledTimes(2)
  expect(invite).toHaveBeenCalledWith(email, { redirectTo: origin + path })
  expect(otp).not.toHaveBeenCalled()
})

test.each(['email_exists', 'user_already_exists'])('Auth confirmation race (%s) falls back to non-creating isolated OTP', async code => {
  invite.mockResolvedValue({ error: { code } })
  await sendOwnershipInvitation(email, id)
  expect((createClient as jest.Mock).mock.calls[0][2]).toEqual({
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'implicit' },
  })
  expect(otp).toHaveBeenCalledWith({ email, options: { shouldCreateUser: false, emailRedirectTo: origin + path } })
})

test('malformed IDs, provider failures, and rate limits do not disclose or retry', async () => {
  const failure = 'Ownership invitation could not be sent'
  await expect(sendOwnershipInvitation(email, '../bad')).rejects.toThrow(failure)
  expect(invite).not.toHaveBeenCalled()
  invite.mockResolvedValueOnce({ error: { code: 'over_email_send_rate_limit', message: email } })
  await expect(sendOwnershipInvitation(email, id)).rejects.toEqual(new Error(failure))
  expect(otp).not.toHaveBeenCalled()
  invite.mockResolvedValueOnce({ error: { code: 'email_exists' } }); otp.mockRejectedValue(new Error(email))
  await expect(sendOwnershipInvitation(email, id)).rejects.toEqual(new Error(failure))
})

test('preview can only read; explicit POST invokes the authenticated acceptance RPC with just the ID', async () => {
  rpc.mockResolvedValueOnce({ data: 'Example project' }).mockResolvedValueOnce({ data: id })
  expect(await (await preview()).json()).toEqual({ siteName: 'Example project', email })
  expect(await (await POST(request({ invitationId: id }))).json()).toEqual({ success: true, siteId: id })
  expect(rpc.mock.calls).toEqual([['read_site_ownership_invitation', { p_invitation_id: id }], ['accept_site_ownership_transfer', { p_invitation_id: id }]])
  expect(createServiceClient).not.toHaveBeenCalled()
})

test('fails closed on malformed input, authority injection, signed-out or unverified identities', async () => {
  expect((await POST(request({ invitationId: 'bad' }))).status).toBe(400)
  expect((await POST(request({ invitationId: id, siteId: id }))).status).toBe(400)
  getUser.mockResolvedValueOnce({ data: { user: null } }).mockResolvedValueOnce({ data: { user: { ...user, email_confirmed_at: null } } })
  expect((await POST(request({ invitationId: id }))).status).toBe(401)
  expect((await preview()).status).toBe(403)
  expect(rpc).not.toHaveBeenCalled()
})

test.each([['P0002', 409], ['23514', 409], ['40001', 503]])('sanitizes RPC failure %s', async (code, status) => {
  rpc.mockResolvedValue({ error: { code, message: 'private information' } })
  const response = await POST(request({ invitationId: id }))
  expect(response.status).toBe(status)
  expect(await response.text()).not.toContain('private information')
})

test('server token-hash template preserves a fixed review target despite stale team metadata', async () => {
  verifyOtp.mockResolvedValue({ error: null })
  const params = new URLSearchParams({ type: 'invite', token_hash: 'mock-hash', next: origin + path })
  const res = await confirm(new Request(`${origin}/api/auth/confirm?${params}`))
  expect(verifyOtp).toHaveBeenCalledWith({ type: 'invite', token_hash: 'mock-hash' })
  expect(res.headers.get('location')).toBe(origin + path)
  expect(rpc).not.toHaveBeenCalled()
})

test('manual OAuth sign-in exchanges PKCE in the recipient browser session and returns to review only', async () => {
  const exchangeCodeForSession = jest.fn().mockResolvedValue({ data: { session: { user } }, error: null })
  ;(createUserSupabase as jest.Mock).mockResolvedValueOnce({ auth: { exchangeCodeForSession } })
  const params = new URLSearchParams({ code: 'mock-code', returnTo: path })
  const res = await oauth(new Request(`${origin}/auth/callback?${params}`))
  expect(exchangeCodeForSession).toHaveBeenCalledWith('mock-code')
  expect(res.headers.get('location')).toBe(origin + path)
  expect(rpc).not.toHaveBeenCalled()
})