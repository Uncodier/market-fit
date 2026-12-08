/** @jest-environment node */
import {reviewPayroll,reviewPayrollPeriod,getPayrollPeriodContext,recordPayment,assignContract,listPayrollRuns} from '@/app/payroll/actions'
import {createClient} from '@/lib/supabase/server'
jest.mock('@/lib/supabase/server',()=>({createClient:jest.fn()}))
const actor='00000000-0000-4000-8000-000000000005',site='00000000-0000-4000-8000-000000000001',scope={site,actor},rpc=jest.fn(),getUser=jest.fn()
beforeEach(()=>{jest.clearAllMocks();(createClient as jest.Mock).mockResolvedValue({auth:{getUser},rpc});getUser.mockResolvedValue({data:{user:{id:actor}}})})
it('checks the actor before a server action acts for a changed session',async()=>{getUser.mockResolvedValue({data:{user:{id:site}}});await expect(reviewPayroll(scope,'2024-01-01')).rejects.toThrow();expect(rpc).not.toHaveBeenCalled()})
it('rejects invalid pay dates and never forwards client-supplied totals or posting status',async()=>{
  await expect(reviewPayroll(scope,'2024-02-30')).rejects.toThrow();expect(rpc).not.toHaveBeenCalled();rpc.mockResolvedValue({data:actor})
  await recordPayment(scope,{run:site,employee:actor,kind:'wages',paid:'2024-02-01',amount:12,reference:'Receipt 34',gross:10000,settled:true});expect(rpc).toHaveBeenCalledWith('payroll_remit',{p_site:site,p_run:site,p_employee:actor,p_kind:'wages',p_paid:'2024-02-01',p_amount:12,p_reference:'Receipt 34'})
})
it('requires explicit payroll inputs rather than imposing statutory defaults',async()=>{await expect(assignContract(scope,{employee:actor,basis:'hourly',rate:20})).rejects.toThrow();expect(rpc).not.toHaveBeenCalled()})
it('validates inclusive dates and the reviewed revision before requesting a period preview or close', async () => {
  await expect(reviewPayrollPeriod(scope,'2024-04-02','2024-04-01')).rejects.toThrow()
  await expect(reviewPayrollPeriod(scope,'2024-04-01','2024-04-31')).rejects.toThrow()
  await expect(reviewPayrollPeriod(scope,'2024-04-01','2024-04-30',true)).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
  const range = {nextStart:'2024-04-01',latestEnd:'2024-05-02'}
  rpc.mockResolvedValueOnce({data:range})
  await expect(getPayrollPeriodContext(scope)).resolves.toEqual(range)
  expect(rpc).toHaveBeenLastCalledWith('payroll_period_context',{p_site:site})
  const snapshot = {employer:'Employer', currency:'USD',periodStart:range.nextStart,periodEnd:'2024-04-30',payDate:'2024-05-01',
    blocked:false,gross:0,net:0,contribution:0,withholding:0,employees:[]}
  const digest = 'b'.repeat(64)
  for (const rev of [null, digest]) {
    rpc.mockResolvedValueOnce({data:{run:site,state:rev ? 'closed':'draft',revision:digest,snapshot,remittances:[]}})
    await reviewPayrollPeriod(scope,range.nextStart,snapshot.periodEnd,rev)
    expect(rpc).toHaveBeenLastCalledWith('payroll_review_period',{
      p_site:site,p_start:range.nextStart,p_end:snapshot.periodEnd,p_close_revision:rev,
    })
  }
})
it('validates history filters and exposes only the saved summary',async()=>{
  await expect(listPayrollRuns(scope,'paid',0)).rejects.toThrow()
  await expect(listPayrollRuns(scope,'all',-1)).rejects.toThrow()
  await expect(listPayrollRuns(scope,'all',0,{from:'2024-02-01',to:'2024-01-01'})).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
  const rows=[{period:'2024-01-01',periodEnd:'2024-01-07',payDate:'2024-01-08',state:'closed',currency:'USD',
    employeeCount:2,gross:100,net:90,withholding:10,contribution:5}]
  rpc.mockResolvedValueOnce({data:rows}).mockResolvedValueOnce({data:[{...rows[0],snapshot:{}}]})
  await expect(listPayrollRuns(scope,'closed',25)).resolves.toEqual(rows)
  expect(rpc).toHaveBeenCalledWith('payroll_run_history',{p_site:site,p_state:'closed',p_offset:25})
  await expect(listPayrollRuns(scope,'all',0)).rejects.toThrow()
  rpc.mockResolvedValueOnce({data:rows})
  await expect(listPayrollRuns(scope,'closed',0,{from:'2024-01-01',to:'2024-01-31'})).resolves.toEqual(rows)
  expect(rpc).toHaveBeenLastCalledWith('payroll_run_history',{p_site:site,p_state:'closed',p_offset:0,p_from:'2024-01-01',p_to:'2024-01-31'})
})
