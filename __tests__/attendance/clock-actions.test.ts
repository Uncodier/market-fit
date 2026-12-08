/** @jest-environment node */
import { createClient } from '@/lib/supabase/server'
import { configureAttendanceSign, punchAttendance, scanAttendanceSign, requestAttendanceCorrection } from '@/app/attendance/clock-actions'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
const rpc = jest.fn(), getUser = jest.fn()
const client = createClient as jest.Mock
const token = '00000000-0000-4000-8000-000000000001'
const requestId = '00000000-0000-4000-8000-000000000002'
const capturedAt = '2026-11-30T12:00:00.000Z'
const input = { token, requestId, capturedAt, action: 'in', version: 1, latitude: 0, longitude: 0, accuracyMeters: 4 }
const receipt = { id: token, siteId: token, employeeId: token, locationId: token, action: 'in', recordedAt: capturedAt,
  timeZone: 'UTC', status: 'confirmed', version: 1 }

beforeEach(() => {
  jest.resetAllMocks()
  client.mockResolvedValue({ auth: { getUser }, rpc })
  getUser.mockResolvedValue({ data: { user: { id: requestId } }, error: null })
})

test('rejects malformed inputs, caller identity overrides and self-asserted live evidence without sending a request', async () => {
  for (const fields of [{ biometricVerified: true }, { siteId: token }, { action: 'auto' }, { latitude: 91 }, { longitude: NaN },
    { capturedAt: 'today' }, { accuracyMeters: 0 }, { version: 0 }]) expect((await punchAttendance({ ...input, ...fields })).data).toBeNull()
  expect((await scanAttendanceSign({ token, mode:'live' })).error).toBeTruthy()
  expect((await configureAttendanceSign({ siteId: token, locationId: token, latitude: 0, longitude: 0,
    radiusMeters: 5, maxAccuracyMeters: 6, timeZone:'UTC' })).error).toBeTruthy()
  expect((await requestAttendanceCorrection({siteId:token,locationId:token,action:'in',proposedAt:capturedAt,
    reason:'missed',requestId,status:'approved'})).error).toBeTruthy()
  expect(client).not.toHaveBeenCalled()
})

test('requires authenticated non-demo client and delegates verification to the narrow punch RPC', async () => {
  getUser.mockResolvedValueOnce({ data: {user: null}, error: null })
  expect((await punchAttendance(input)).error).toBe('Sign in to continue.')
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValue({data:receipt,error:null})
  expect(await punchAttendance(input)).toEqual({data:receipt,error:null})
  expect(client).toHaveBeenCalledWith(true)
  expect(rpc).toHaveBeenCalledWith('attendance_confirm_punch',{p_token:token,p_version:1,p_request:requestId,p_action:'in',
    p_lat:0,p_lon:0,p_accuracy:4,p_captured:capturedAt})
})

test('fails closed on missing migration, wrong response, and transport errors without disclosing raw error text', async () => {
  rpc.mockResolvedValueOnce({data:receipt,error:{message:'server-secret'}})
    .mockResolvedValueOnce({data:{...receipt,status:'pending'},error:null}).mockRejectedValueOnce(new Error('server-secret'))
  for (let i=0;i<3;i++) {
    const result=await punchAttendance(input)
    expect(result.data).toBeNull(); expect(result.error).toMatch(/not confirmed/i); expect(result.error).not.toContain('server-secret')
  }
})