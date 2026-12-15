/** @jest-environment node */
import { POST } from '@/app/api/attendance/payroll/cutoff/route'
import { createServiceClient } from '@/lib/supabase/server'
jest.mock('@/lib/supabase/server',()=>({createServiceClient:jest.fn()}))
const old=process.env.ATTENDANCE_PAYROLL_WORKER_SECRET, secret='test-only-random-worker-key-32-bytes-long'
function request(key?:string,body?:string){return new Request('https://example.test/api/attendance/payroll/cutoff',{method:'POST',headers:key?{authorization:`Bearer ${key}`}:{},body})}
afterEach(()=>{jest.clearAllMocks();if(old===undefined)delete process.env.ATTENDANCE_PAYROLL_WORKER_SECRET;else process.env.ATTENDANCE_PAYROLL_WORKER_SECRET=old})
it('refuses misconfiguration, arbitrary tenants and missing credentials before elevation',async()=>{
  delete process.env.ATTENDANCE_PAYROLL_WORKER_SECRET;expect((await POST(request())).status).toBe(503)
  process.env.ATTENDANCE_PAYROLL_WORKER_SECRET=secret;expect((await POST(request('other'))).status).toBe(401)
  expect((await POST(request(secret,'{"site":"arbitrary"}'))).status).toBe(400);expect(createServiceClient).not.toHaveBeenCalled()
})
it('dispatches a fixed parameterless operation and exposes only bounded counters',async()=>{
  process.env.ATTENDANCE_PAYROLL_WORKER_SECRET=secret;const rpc=jest.fn().mockResolvedValue({data:{processed:2,failed:0},error:null});jest.mocked(createServiceClient).mockResolvedValue({rpc} as never)
  const res=await POST(request(secret));expect(await res.json()).toEqual({processed:2,failed:0});expect(rpc).toHaveBeenCalledWith('payroll_process_cutoffs')
})