/** @jest-environment node */
import { createClient } from '@/lib/supabase/server'
import { changeEmployee, preflightRoster, importRoster, provisionEmployee, findManagers, readDirectory, readOrgDepartments, readOrgDirectory, readEnrollments } from '@/app/hr/people-actions'

jest.mock('@/lib/supabase/server',()=>({ createClient:jest.fn() }))
let mockDemoCookie = ''
jest.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:mockDemoCookie})})}))
const scope={ site:'00000000-0000-4000-8000-000000000001',actor:'00000000-0000-4000-8000-000000000002' }
const employee='00000000-0000-4000-8000-000000000003'
const row={ name:'Casey',email:null,branch:null }, rpc=jest.fn(),getUser=jest.fn(),from=jest.fn()
beforeEach(()=>{
  mockDemoCookie = ''
  jest.resetAllMocks(); (createClient as jest.Mock).mockResolvedValue({auth:{getUser},rpc,from})
  getUser.mockResolvedValue({data:{user:{id:scope.actor}}});rpc.mockImplementation((name)=>Promise.resolve({data:name==='attendance_is_admin'?true:employee}))
})
it('rejects forged live scopes in demo sessions before connecting to the backend',async()=>{
  mockDemoCookie='demo-habituall'
  await expect(readEnrollments(scope,'active',0)).rejects.toThrow()
  await expect(readOrgDirectory(scope,{status:'all',department:null,search:''},0)).rejects.toThrow()
  await expect(provisionEmployee(scope,{...row,enableAttendance:false})).rejects.toThrow()
  expect(createClient).not.toHaveBeenCalled()
})
it('requires matching authenticated actor and positive site admin check on reads and writes',async()=>{
  await expect(readDirectory({...scope,actor:employee},'',0)).rejects.toThrow();expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValue({data:false});await expect(importRoster(scope,[row])).rejects.toThrow()
  await expect(readEnrollments(scope,'pending',0)).rejects.toThrow();expect(from).not.toHaveBeenCalled()
  expect(rpc.mock.calls.map(c=>c[0])).toEqual(['attendance_is_admin','attendance_is_admin']);expect(createClient).toHaveBeenCalledWith(true)
})
it('binds employee-only mutations to selected site before calling any write RPC',async()=>{
  const query={select:jest.fn().mockReturnThis(),eq:jest.fn().mockReturnThis(),single:jest.fn().mockResolvedValue({data:null})};from.mockReturnValue(query)
  const input={kind:'decision',employee,decision:'verify',reason:'Confirm branch',branch:null}
  await expect(changeEmployee(scope,input)).rejects.toThrow();expect(query.eq.mock.calls).toEqual([['site_id',scope.site],['id',employee]])
  expect(rpc).toHaveBeenCalledTimes(1);query.single.mockResolvedValue({data:{id:employee}});await changeEmployee(scope,input)
  expect(rpc).toHaveBeenLastCalledWith('attendance_decide_enrollment',{p_employee_id:employee,p_decision:'verify',p_reason:'Confirm branch',p_location_id:null})
})
it('uses the scoped dry-run and atomic HR-only confirmation, never a generic provisioning mutation',async()=>{
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:['missing_email']})
  await expect(preflightRoster(scope,[row])).resolves.toEqual(['missing_email'])
  expect(rpc).toHaveBeenLastCalledWith('attendance_hr_roster',{p_site_id:scope.site,p_rows:[row],p_confirm:false})
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:['missing_email']})
  await expect(importRoster(scope,[row])).resolves.toEqual(['missing_email'])
  expect(rpc).toHaveBeenLastCalledWith('attendance_hr_roster',{p_site_id:scope.site,p_rows:[row],p_confirm:true})
  await expect(importRoster(scope,[{...row,enableAttendance:true}])).rejects.toThrow()
  await expect(provisionEmployee(scope,{...row,enableAttendance:true})).rejects.toThrow();expect(rpc).toHaveBeenCalledTimes(4)
})
it('uses search and bounded directory pages, with no private profile reads',async()=>{
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:[]});expect(await readDirectory(scope,' Case ',20)).toEqual({employees:[],managers:[],more:false,assignments:[]})
  expect(rpc).toHaveBeenLastCalledWith('attendance_directory',{p_site_id:scope.site,p_search:'Case',p_offset:20,p_limit:21});expect(from).not.toHaveBeenCalled()
})
it('uses stable IDs and an explicit effective date for manager changes', async()=>{
  from.mockReturnValue({select:jest.fn().mockReturnThis(),eq:jest.fn().mockReturnThis(),single:jest.fn().mockResolvedValue({data:{id:employee}})})
  await changeEmployee(scope,{kind:'manager',employee,manager:null,date:'2027-02-01',reason:'Department transfer'})
  expect(rpc).toHaveBeenLastCalledWith('attendance_set_manager',{p_employee_id:employee,p_manager_id:null,p_effective_date:'2027-02-01',p_reason:'Department transfer'})
})
it('validates org filters, returns a bounded page with employment status and only enriches visible employees', async()=>{
  const filters = {search:'  Case ',department:'Design',status:'all'}
  await expect(readOrgDirectory(scope,{...filters,status:'pending'},0)).rejects.toThrow()
  await expect(readOrgDirectory(scope,filters,-1)).rejects.toThrow()
  expect(rpc.mock.calls.every(([name])=>name==='attendance_is_admin')).toBe(true)
  const rows = Array.from({length:21},(_,i)=>({ id:`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`,
    display_name:'Case',location_id:null,department:'Design',job_title:null,employee_number:null,
    manager_id:employee,needs_reassignment:false,employment_active:false }))
  const query = { select:jest.fn().mockReturnThis(),eq:jest.fn().mockReturnThis(),in:jest.fn().mockResolvedValue({data:[]}) }
  from.mockReturnValue(query)
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:rows})
  expect(await readOrgDirectory(scope,filters,20)).toEqual({employees:rows.slice(0,20),managers:[],assignments:[],more:true})
  expect(rpc).toHaveBeenLastCalledWith('attendance_org_directory',{p_site_id:scope.site,p_status:'all',p_department:'Design',p_search:'Case',p_offset:20,p_limit:21})
  expect(query.eq.mock.calls).toEqual([['site_id',scope.site],['employment_active',true],['site_id',scope.site]])
  expect(query.in.mock.calls).toEqual([['id',[employee]],['employee_id',rows.slice(0,20).map(r=>r.id)]])
})
it('checks auth actor and site admin before department and directory reads; manager lookup stays on its active-only RPC', async()=>{
  const filters = {search:'',department:null,status:'all'}
  for (const read of [readOrgDepartments,(c:unknown)=>readOrgDirectory(c,filters,0)]) {
    rpc.mockClear()
    await expect(read({...scope,actor:employee})).rejects.toThrow('Access unavailable')
    expect(rpc).not.toHaveBeenCalled()
    rpc.mockResolvedValueOnce({data:false})
    await expect(read(scope)).rejects.toThrow('Access unavailable')
    expect(rpc.mock.calls).toEqual([['attendance_is_admin',{p_site_id:scope.site}]])
  }
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:['Design']})
  expect(await readOrgDepartments(scope)).toEqual(['Design'])
  expect(rpc).toHaveBeenLastCalledWith('attendance_org_departments',{p_site_id:scope.site})
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:[]})
  await findManagers(scope,'Case');expect(rpc).toHaveBeenLastCalledWith('attendance_directory',{p_site_id:scope.site,p_search:'Case',p_limit:20,p_offset:0})
})
it('requires an explicit valid last day for termination and reports only the recognized frozen payroll conflict', async()=>{
  from.mockReturnValue({select:jest.fn().mockReturnThis(),eq:jest.fn().mockReturnThis(),single:jest.fn().mockResolvedValue({data:{id:employee}})})
  const input={kind:'terminate',employee,lastDay:'2024-01-03',reason:'Final working day'}
  for(const lastDay of [null,'2024-02-31',''])await expect(changeEmployee(scope,{...input,lastDay})).rejects.toThrow()
  await expect(changeEmployee(scope,{kind:'decision',employee,decision:'terminated',reason:'Stop',branch:null})).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled();await changeEmployee(scope,input)
  expect(rpc).toHaveBeenLastCalledWith('attendance_terminate_employment',{p_employee_id:employee,p_last_day:'2024-01-03',p_reason:'Final working day'})
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({error:{message:'Last employment day conflicts with closed payroll'}})
  expect(await changeEmployee(scope,input)).toBe('closed_payroll_conflict')
})
