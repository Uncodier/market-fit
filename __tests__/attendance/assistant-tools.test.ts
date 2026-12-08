/** @jest-environment node */
import { POST } from '@/app/api/attendance/assistant/[tool]/route'
import { attendanceAssistantTools } from '@/app/attendance/assistant-tools'
import { callRegisteredAttendanceTool } from '@/app/attendance/assistant-adapter'
import { registrationCandidates } from '@/app/attendance/assistant-registration'
import { createClient as cookieClient } from '@/lib/supabase/server'
import { createClient as bearerClient } from '@supabase/supabase-js'

jest.mock('server-only', () => ({}))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }))
const siteId = '00000000-0000-4000-8000-000000000001'
const locationId = '00000000-0000-4000-8000-000000000002'
const sign = '00000000-0000-4000-8000-000000000003'
const actorId = '00000000-0000-4000-8000-000000000004'
const jwt = (role: string) => `abc.${Buffer.from(JSON.stringify({ role, sub: actorId })).toString('base64url')}.abc`
const client = { auth: { getUser: jest.fn() }, rpc: jest.fn() }
const time = '2026-11-20T09:00:00+01:00'
const leak = { latitude: 12, salary: 234, employeeId: actorId, reviewReason: 'private HR', token: sign }
const branch = { siteId, locationId, version: 3, eligible: true, nextAction: 'in', branchName: 'North' }
const correction = { id: sign, locationId, punchId: null, action: 'in', proposedAt: time, status: 'pending' }
const saved = { ...process.env }
afterAll(() => { process.env = saved })
beforeEach(() => {
  jest.resetAllMocks()
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.test'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = jwt('anon')
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  jest.mocked(cookieClient).mockResolvedValue(client)
  jest.mocked(bearerClient).mockReturnValue(client as unknown as ReturnType<typeof bearerClient>)
  client.auth.getUser.mockResolvedValue({ data: { user: { role: 'authenticated', id: actorId } }, error: null })
})
function post(tool: string, input: unknown, headers: Record<string,string> = {}) {
  return POST(new Request(`https://local.test/api/attendance/assistant/${tool}`, {
    method: 'POST', headers: { cookie: 'session=test', 'content-type': 'application/json', ...headers }, body: JSON.stringify(input),
  }), { params: Promise.resolve({ tool }) })
}
const row = (data: unknown) => client.rpc.mockResolvedValueOnce({ data, error: null })

it('exposes only fixed descriptors; registrations require independent opt-in', () => {
  delete process.env.ATTENDANCE_INSTANCE_TOOLS_ENABLED; delete process.env.ATTENDANCE_GEAR_TOOLS_ENABLED
  expect(registrationCandidates('instance')).toEqual([]); expect(registrationCandidates('gear')).toEqual([])
  process.env.ATTENDANCE_INSTANCE_TOOLS_ENABLED = 'true'
  expect(registrationCandidates('instance')).toBe(attendanceAssistantTools); expect(registrationCandidates('gear')).toEqual([])
  process.env.ATTENDANCE_GEAR_TOOLS_ENABLED = 'true'
  expect(registrationCandidates('gear')).toBe(attendanceAssistantTools)
  for (const t of attendanceAssistantTools) {
    expect(t.transport.path).toBe(`/api/attendance/assistant/${t.function.name}`)
    expect(JSON.stringify(t.function.parameters)).not.toMatch(/latitude|longitude|token|employeeId|password|employee_id|biometric|channel/i)
  }
})
it.each(['', 'Basic foo', `Bearer ${jwt('service_role')}`, `Bearer ${jwt('anon')}`])('never downgrades rejected Authorization to a cookie', async authorization => {
  expect((await post('employee_get_my_status', { siteId }, { authorization })).status).toBe(401)
  expect(cookieClient).not.toHaveBeenCalled(); expect(client.rpc).not.toHaveBeenCalled()
})
it('uses verified delegated identity without workspace membership or model identity', async () => {
  row({ enrollmentState: 'pending', ...leak })
  const response = await post('employee_get_my_status', { siteId }, { authorization: `Bearer ${jwt('authenticated')}` })
  expect(client.auth.getUser).toHaveBeenCalledWith(jwt('authenticated'))
  expect(cookieClient).not.toHaveBeenCalled(); expect(client.rpc).toHaveBeenCalledWith('attendance_my_status', { p_site_id: siteId })
  expect(await response.json()).toEqual({ status: { enrollmentState: 'pending' } })
  expect(response.headers.get('cache-control')).toBe('private, no-store')
})
it('requires real authenticated same-origin cookies, not demo or anonymous identity', async () => {
  expect((await post('employee_begin_signup', {}, { origin: 'https://foreign.test' })).status).toBe(403)
  client.auth.getUser.mockResolvedValueOnce({ data: { user: { role: 'authenticated', is_anonymous: true } } })
  expect((await post('employee_begin_signup', {})).status).toBe(401)
  expect(cookieClient).toHaveBeenCalledWith(true)
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = jwt('service_role')
  expect((await post('employee_begin_signup', {})).status).toBe(503)
})
it.each(['attendance_resolve_scan','attendance_prepare_punch','attendance_confirm_punch'])('%s resolves only the private sign and never records a punch', async tool => {
  row({ ...branch, ...leak })
  const response = await post(tool, {}, { 'x-attendance-sign': sign })
  const result = await response.json()
  expect(result.branch).toEqual(branch)
  if (tool !== 'attendance_resolve_scan') expect(result).toMatchObject({ outcome: 'web_required', path: '/clock' })
  expect(client.rpc.mock.calls).toEqual([['attendance_resolve_scan', { p_token: sign }]])
})
it('without a scan asks for private web capture, never fabricates evidence', async () => {
  expect(await (await post('attendance_confirm_punch', {})).json()).toMatchObject({ outcome: 'web_required', path: '/clock' })
  expect(client.rpc).not.toHaveBeenCalled()
})
it('requests enrollment at DB-resolved branch and reads actual status', async () => {
  row(branch); row(actorId); row({ enrollmentState: 'rejected' })
  expect(await (await post('employee_complete_signup', { displayName: 'Alice' }, { 'x-attendance-sign': sign })).json()).toEqual({ status: { enrollmentState: 'rejected' } })
  expect(client.rpc).toHaveBeenCalledWith('attendance_request_enrollment', { p_site_id: siteId, p_location_id: locationId, p_channel: 'web', p_display_name: 'Alice' })
})
it.each(['pending','pending_adjustment'])('projects personal receipts and the exact %s correction state without admin data', async status => {
  const receipt = { id: locationId, action: 'in', locationId, recordedAt: time, status: 'confirmed', timeZone: 'UTC' }
  const change = { ...correction, status }
  row({ enrollmentState: 'active' }); row([{ ...receipt, ...leak }]); row([{ ...change, ...leak }])
  expect(await (await post('attendance_get_my_summary', { siteId })).json()).toEqual({ receipts: [receipt], corrections: [change] })
  expect(client.rpc).toHaveBeenCalledWith('attendance_list_corrections', { p_site: siteId, p_scope: 'personal' })
})
it('passes stable correction request ID and never claims approval', async () => {
  row({ ...correction, ...leak })
  const input = { siteId, locationId, action: 'in', proposedAt: time, reason: 'Missed punch', requestId: sign }
  expect(await (await post('attendance_request_correction', input)).json()).toEqual({ correction })
  expect(client.rpc).toHaveBeenCalledWith('attendance_request_correction', { p_site: siteId, p_location: locationId,
    p_punch: null, p_request: sign, p_action: 'in', p_proposed: time, p_reason: 'Missed punch' })
})
it('fails closed on denied or malformed RPC results', async () => {
  row(null)
  expect((await post('attendance_get_my_summary', { siteId })).status).toBe(403)
  client.rpc.mockResolvedValueOnce({ data: null, error: { message: 'private HR' } })
  const denied = await post('employee_get_my_status', { siteId })
  expect(denied.status).toBe(422); expect(await denied.text()).not.toContain('private HR')
  row({ ...leak }); expect((await post('attendance_resolve_scan', {}, { 'x-attendance-sign': sign })).status).toBe(502)
})
it('rejects model evidence, identity overrides, unexpected tools and oversized bodies', async () => {
  for (const input of [{ latitude: 1 }, { verified: true }, { userId: actorId }, { token: sign }]) {
    expect((await post('attendance_confirm_punch', input)).status).toBe(400)
  }
  expect((await post('attendance_list_punches', {})).status).toBe(404)
  expect((await post('employee_begin_signup', 'x'.repeat(9000))).status).toBe(413)
  expect((await post('employee_begin_signup', {}, { 'content-type': 'text/plain' })).status).toBe(415)
  expect(client.rpc).not.toHaveBeenCalled()
})

it.each(['instance', 'gear'] as const)('runs %s only on its fixed HTTPS route with private transport context', async surface => {
  const setting = surface === 'instance' ? 'ATTENDANCE_INSTANCE_TOOLS_ENABLED' : 'ATTENDANCE_GEAR_TOOLS_ENABLED'
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.test'
  const session = { userAccessToken: jwt('authenticated'), scannedSign: sign }
  const fetcher = jest.spyOn(global, 'fetch').mockResolvedValue(Response.json({ outcome: 'web_required' }))
  try {
    delete process.env[setting]
    await expect(callRegisteredAttendanceTool(surface, session, 'attendance_confirm_punch', {})).rejects.toThrow('not enabled')
    process.env[setting] = 'true'
    await expect(callRegisteredAttendanceTool(surface, session, 'https://foreign.test', {})).rejects.toThrow('not enabled')
    await expect(callRegisteredAttendanceTool(surface, { userAccessToken: jwt('service_role') }, 'attendance_confirm_punch', {})).rejects.toThrow('session required')
    expect(fetcher).not.toHaveBeenCalled()
    expect(await callRegisteredAttendanceTool(surface, session, 'attendance_confirm_punch', {})).toEqual({ outcome: 'web_required' })
    expect(fetcher).toHaveBeenCalledWith(new URL('https://app.test/api/attendance/assistant/attendance_confirm_punch'), expect.objectContaining({
      method: 'POST', redirect: 'error', body: '{}', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.userAccessToken}`, 'X-Attendance-Sign': sign },
    }))
  } finally { fetcher.mockRestore() }
})
it('cannot claim WhatsApp enrollment from an unverified delegated channel', async () => {
  const response = await post('employee_complete_signup', { displayName: 'Alice' }, { authorization: `Bearer ${jwt('authenticated')}`, 'x-attendance-sign': sign })
  expect(await response.json()).toMatchObject({ outcome: 'web_required', purpose: 'enrollment' })
  expect(client.rpc).not.toHaveBeenCalled()
})
