/** @jest-environment node */
import { createClient } from '@/lib/supabase/server'
import { issueLivePreview, revokeLivePreview, scanLivePreview } from '@/app/attendance/live/actions'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
const token = '00000000-0000-4000-8000-000000000001'
const branch = { siteId: token, locationId: token }
const getUser = jest.fn(), rpc = jest.fn()
beforeEach(() => {
  jest.resetAllMocks(); (createClient as jest.Mock).mockResolvedValue({ auth:{ getUser }, rpc })
  getUser.mockResolvedValue({data:{user:{id:token}},error:null})
})

it('rejects client evidence, employee overrides and malformed handles before opening the database client', async () => {
  for (const extra of [{ verifiedPhone:true },{ deviceId:token },{ biometricVerified:true },{ userId:token },{ action:'in' }])
    expect(await scanLivePreview({ token,...extra })).toBeNull()
  expect(await issueLivePreview({...branch,displayId:'new'})).toBeNull()
  expect(await revokeLivePreview({...branch,displayId:token})).toBeNull()
  expect(createClient).not.toHaveBeenCalled()
})

it('requires an authenticated, non-anonymous identity and never substitutes another RPC after failure', async () => {
  getUser.mockResolvedValueOnce({data:{user:null}}).mockResolvedValueOnce({data:{user:{id:token,is_anonymous:true}}})
  expect(await scanLivePreview({token})).toBeNull(); expect(await scanLivePreview({token})).toBeNull()
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({data:{branchName:'N',status:'confirmed'}})
    .mockResolvedValueOnce({data:{branchName:'N',status:'not_recorded'}})
  expect(await scanLivePreview({token})).toBeNull(); expect(await scanLivePreview({token})).toBeNull()
  expect(await scanLivePreview({token})).toEqual({branchName:'N',status:'not_recorded'})
  expect(rpc.mock.calls).toEqual(Array(3).fill(['attendance_resolve_live_preview',{p_token:token}]))
  expect(createClient).toHaveBeenCalledWith(true)
})