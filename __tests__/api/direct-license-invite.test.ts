/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { deliverDirectLicenseInvite } from '@/lib/licenses/direct-license-invite.server'
import { createServiceApiClient } from '@/lib/supabase/server-client'
import { POST } from '@/app/api/licenses/invitations/recover/route'

jest.mock('@/lib/supabase/server-client', () => ({ createServiceApiClient: jest.fn() }))

const license = randomUUID(), email = 'recipient@example.test', origin = 'https://workspace.example.test'
const privateDetails = `${email} https://private.example.test/confirm?token=mocked-secret`
const generic = new Error('License invitation requires follow-up')
const rpc = jest.fn(), invite = jest.fn()
const savedEnv = { DIRECT_LICENSE_APP_ORIGIN: process.env.DIRECT_LICENSE_APP_ORIGIN, SERVICE_API_KEY: process.env.SERVICE_API_KEY }
const workerKey = randomUUID()
const worker = (key: string, query = '', body?: string) => new Request(`${origin}/api/licenses/invitations/recover${query}`, {
  method: 'POST', headers: { 'x-api-key': key, host: 'untrusted.example.test' }, body,
})
const call = () => deliverDirectLicenseInvite(license, ` ${email.toUpperCase()} `)
let action: 'send' | 'done' | 'wait' | 'review', ack: boolean

beforeEach(() => {
  jest.resetAllMocks()
  process.env.DIRECT_LICENSE_APP_ORIGIN = origin; process.env.SERVICE_API_KEY = workerKey
  action = 'send'; ack = true
  ;(createServiceApiClient as jest.Mock).mockReturnValue({ auth: { admin: { inviteUserByEmail: invite } }, rpc })
  rpc.mockImplementation(async (name, params) => {
    if (name === 'claim_direct_license_invite') return { data: action === 'send'
      ? { action, email, attempt_id: params.p_attempt_id } : { action } }
    if (name === 'finish_direct_license_invite') return { data: ack }
    if (name === 'due_direct_license_invites') return { data: [{ license_id: license }] }
    throw new Error('Unexpected RPC')
  })
  invite.mockResolvedValue({ data: { user: { email, invited_at: '2026-12-12' } }, error: null })
})
afterAll(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value
  }
})

test('calls Auth only after a bound system claim and acknowledges the same attempt, with no token carrying entitlement', async () => {
  await call()
  const { p_attempt_id: attempt } = rpc.mock.calls[0][1]
  expect(createServiceApiClient).toHaveBeenCalledWith(null, { access: 'system', requestTimeoutMs: 8000 })
  expect(rpc.mock.calls).toEqual([
    ['claim_direct_license_invite', { p_license_id: license, p_expected_email: email, p_attempt_id: attempt }],
    ['finish_direct_license_invite', { p_license_id: license, p_result: 'accepted', p_attempt_id: attempt }],
  ])
  expect(invite.mock.calls).toEqual([[email, { redirectTo: `${origin}/licenses` }]])
  expect(invite.mock.invocationCallOrder[0]).toBeGreaterThan(rpc.mock.invocationCallOrder[0])
  action = 'done'; await call(); expect(invite).toHaveBeenCalledTimes(1)
})

test.each(['done','wait','review'] as const)('never sends when a claim says %s', async state => {
  action = state
  if (state === 'done') await call(); else await expect(call()).rejects.toEqual(generic)
  expect(invite).not.toHaveBeenCalled(); expect(rpc).toHaveBeenCalledTimes(1)
})

test('does not trust foreign addresses, attempts or malformed SQL claims, and never propagates raw errors', async () => {
  for (const override of [{ email: 'other@example.test' }, { attempt_id: randomUUID() }, { action: privateDetails }]) {
    rpc.mockImplementationOnce(async (_name, params) => ({ data: { action: 'send', attempt_id: params.p_attempt_id, email, ...override } }))
    await expect(call()).rejects.toEqual(generic)
  }
  rpc.mockRejectedValueOnce(new Error(privateDetails)); await expect(call()).rejects.toEqual(generic)
  expect(invite).not.toHaveBeenCalled()
})

test.each(['', `${origin}/evil`, `${origin}/`, 'https://user:secret@workspace.example.test', 'http://workspace.example.test', '//foreign.test'])
('rejects an absent or noncanonical origin before claiming (%#)', async invalid => {
  process.env.DIRECT_LICENSE_APP_ORIGIN = invalid
  await expect(call()).rejects.toEqual(generic); expect(rpc).not.toHaveBeenCalled(); expect(invite).not.toHaveBeenCalled()
})

test('rejects invalid webhook identity before constructing service access', async () => {
  await expect(deliverDirectLicenseInvite('invalid',email)).rejects.toEqual(generic)
  await expect(deliverDirectLicenseInvite(license,'invalid')).rejects.toEqual(generic)
  expect(createServiceApiClient).not.toHaveBeenCalled()
})

test.each([['over_email_send_rate_limit','retry'],['signup_disabled','retry'],['user_already_exists','retry'],
  ['hook_timeout','review'],['unexpected_failure','review']])('records only a safe disposition for Auth %s', async (code, result) => {
  invite.mockResolvedValue({ error: { code, message: privateDetails } })
  await expect(call()).rejects.toEqual(generic)
  expect(rpc.mock.calls.at(-1)).toEqual(['finish_direct_license_invite', {
    p_license_id: license, p_attempt_id: rpc.mock.calls[0][1].p_attempt_id, p_result: result,
  }]); expect(invite).toHaveBeenCalledTimes(1)
})

test('timeout or unexpected user response requires review; missing SQL acknowledgement never reports success', async () => {
  invite.mockRejectedValueOnce(new Error(privateDetails)).mockResolvedValueOnce({ error: null, data: { user: { email: 'other@example.test' } } })
  for (let i = 0; i < 2; i++) {
    await expect(call()).rejects.toEqual(generic); expect(rpc.mock.calls.at(-1)?.[1].p_result).toBe('review')
  }
  ack = false; await expect(call()).rejects.toEqual(generic); expect(invite).toHaveBeenCalledTimes(3)
})

test('worker rejects unauthenticated and parameterized sweeps; neither public inputs nor responses enumerate accounts', async () => {
  expect((await POST(worker('invalid'))).status).toBe(401)
  expect((await POST(worker(workerKey,`?email=${email}`))).status).toBe(400)
  expect((await POST(worker(workerKey,'',JSON.stringify({ email })))).status).toBe(400)
  expect(createServiceApiClient).not.toHaveBeenCalled()
  const res = await POST(worker(workerKey)); expect(res.status).toBe(204); expect(await res.text()).toBe('')
  expect(rpc.mock.calls[1][1].p_expected_email).toBeNull()
  expect(invite.mock.calls).toEqual([[email, { redirectTo: `${origin}/licenses` }]])
  rpc.mockRejectedValueOnce(new Error(privateDetails)); const fail = await POST(worker(workerKey))
  expect(fail.status).toBe(503); expect(await fail.text()).toBe('')
})