import { availableDemos, getDemoData } from '@/lib/demo-data'
import { demoApprovedWeek, getWorkforceDemo } from '@/lib/demo-data/workforce'
import { demoPayrollRun } from '@/app/payroll/demo-runs'

const at = new Date('2027-01-01T00:00:01Z')

it.each(availableDemos)('uses the actual branches of $id and derives the payslip from the demonstrated hours',async ({id})=>{
  const demo=getWorkforceDemo(id,at)!
  const full=await getDemoData(id)
  expect(full?.locations).toEqual(expect.arrayContaining(demo.branches.map(branch=>expect.objectContaining({id:branch.id,site_id:id,name:branch.name}))))
  expect(demo.closedStart).toBe('2026-12-14');expect(demo.draftStart).toBe('2026-12-21');expect(demo.paidOn<=demo.today).toBe(true)
  const evidence=demoApprovedWeek(demo,demo.closedStart)
  const run=demoPayrollRun(demo,demo.closedStart)!
  expect(run.snapshot).toMatchObject({blocked:false,currency:demo.currency,gross:2000,withholding:200,net:1800,contribution:100})
  for(const emp of run.snapshot.employees){
    const days=evidence.filter(r=>r.employee.id===emp.employee)
    expect(days.reduce((sum,row)=>sum+row.approvedHours,0)).toBe(40)
    expect(emp.lines[0].segments.map(s=>s.evidence.approval_id)).toEqual(days.map(row=>row.approvalId))
  }
  expect(run.remittances[0]).toMatchObject({paid_on:demo.paidOn,amount:900,kind:'wages'})
  const draft=demoPayrollRun(demo,demo.draftStart)!
  expect(draft.snapshot.blocked).toBe(true)
  expect(draft.snapshot.employees.filter(e=>e.issues.length).map(e=>e.employee)).toEqual(demoApprovedWeek(demo,demo.draftStart).filter(row=>!row.approvalId).map(row=>row.employee.id))
})

it('never creates a sample for an unknown or real site, and never shares synthetic employee or run IDs between demos',()=>{
  for(const id of [null,'demo-missing','constructor','__proto__','00000000-0000-4000-8000-000000000001'])expect(getWorkforceDemo(id,at)).toBeNull()
  const ids=availableDemos.flatMap(({id})=>{const demo=getWorkforceDemo(id,at)!;return [...demo.employees.map(e=>e.id),demo.closedRunId,demo.draftRunId]})
  expect(new Set(ids).size).toBe(ids.length)
})
