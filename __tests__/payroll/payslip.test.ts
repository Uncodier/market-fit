/** @jest-environment node */
import {PDFDocument, PDFPage} from 'pdf-lib'
import {personalPayslip} from '@/lib/payroll/pdf'
import {GET} from '@/app/clock/payslips/[id]/route'
import {createClient} from '@/lib/supabase/server'
jest.mock('@/lib/supabase/server',()=>({createClient:jest.fn()}))
const id='00000000-0000-4000-8000-000000000005',call=()=>GET(new Request('https://example.test/clock/payslips/'+id),{params:Promise.resolve({id})})
const terms={id,contract_type:'Permanent',basis:'hourly',rate:20,multiplier:1.5,withholding_pct:10,contribution_pct:5,starts:'2024-01-01',ends:'2024-01-07'}
const body={id,statement:{employer:'Payroll Ltd',employee:id,name:'職員',currency:'USD',periodStart:terms.starts,periodEnd:terms.ends,payDate:'2024-01-09',gross:920,withholding:92,contribution:46,net:828,issues:[],lines:[{ordinaryMinutes:2400,extraMinutes:240,contract:terms,gross:920,withholding:92,contribution:46,segments:[]}]}}
const rpc=jest.fn(),getUser=jest.fn()
beforeEach(()=>{jest.clearAllMocks();(createClient as jest.Mock).mockResolvedValue({auth:{getUser},rpc});getUser.mockResolvedValue({data:{user:{id}}})})
it('generates a valid, paginated internal PDF with non-Latin input',async()=>{
  const bytes=await personalPayslip({...body,statement:{...body.statement,lines:Array.from({length:30},()=>body.statement.lines[0])}})
  const pdf=await PDFDocument.load(bytes);expect(pdf.getTitle()).toBe('Internal payslip');expect(pdf.getPageCount()).toBeGreaterThan(1)
})
it('prints a monthly salary without inventing attendance information',async()=>{
  const draw = jest.spyOn(PDFPage.prototype,'drawText')
  try {
    await personalPayslip({...body,statement:{...body.statement,lines:[{...body.statement.lines[0],ordinaryMinutes:0,extraMinutes:0,
      contract:{...terms,basis:'fixed',rate_unit:'monthly',rate:30000}}]}})
    const text=draw.mock.calls.map(([value])=>value).join('\n')
    expect(text).toContain('Fixed monthly salary: USD 30000')
    expect(text).not.toContain('Approved time:')
  } finally {draw.mockRestore()}
})
it('prints the frozen earning breakdown as well as the inclusive gross',async()=>{
  const draw = jest.spyOn(PDFPage.prototype,'drawText')
  try {
    const item={id,kind:'commission',day:'2024-01-03',description:'Sale 7',amount:30}
    await personalPayslip({...body,statement:{...body.statement,gross:950,withholding:95,contribution:47.5,net:855,
      lines:[{...body.statement.lines[0],earnings:[item],gross:950,withholding:95,contribution:47.5}]}})
    const text=draw.mock.calls.map(([value])=>value)
    expect(text).toContain('Commission (2024-01-03): Sale 7 - USD 30.00')
    expect(text).toContain('Gross pay: USD 950.00')
    expect(text).toContain('Net pay: USD 855.00')
  } finally {draw.mockRestore()}
})
it('requires an actual session and only invokes the self-scoped lookup; never publicly caches private PDFs',async()=>{
  rpc.mockResolvedValue({data:body});const ok=await call();expect(ok.status).toBe(200);expect(ok.headers.get('Cache-Control')).toContain('no-store');expect(ok.headers.get('Content-Type')).toBe('application/pdf');expect(rpc).toHaveBeenCalledWith('payroll_my_slip',{p_id:id});expect(createClient).toHaveBeenCalledWith(true)
  rpc.mockResolvedValue({data:null});expect((await call()).status).toBe(404);getUser.mockResolvedValue({data:{user:null}});rpc.mockClear();expect((await call()).status).toBe(404);expect(rpc).not.toHaveBeenCalled()
})
it('rejects invalid document IDs before any database read',async()=>{const bad=await GET(new Request('https://example.test'),{params:Promise.resolve({id:'bad'})});expect(bad.status).toBe(404);expect(createClient).not.toHaveBeenCalled()})
