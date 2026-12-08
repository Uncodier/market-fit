import { addEmployeeEarning, readEmployeeEarnings, readEmployeeAttendance, readEmployeePayroll, readEmployeeProfile } from '@/app/employee/actions'
import { hasPeopleDemoCookie } from '@/app/hr/live-request'
import { createClient } from '@/lib/supabase/server'

jest.mock('@/app/hr/live-request', () => ({ hasPeopleDemoCookie: jest.fn() }))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))

const [site, actor, employee] = [1,2,3].map(id => `00000000-0000-4000-8000-00000000000${id}`)
const scope = { site, actor }
const getUser = jest.fn()
const rpc = jest.fn()

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(hasPeopleDemoCookie).mockResolvedValue(false)
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser }, rpc } as unknown as Awaited<ReturnType<typeof createClient>>)
  getUser.mockResolvedValue({ data: { user: { id: actor } }, error: null })
})

it('reads a single employee and validates the attendance page before sending an RPC', async () => {
  await expect(readEmployeeAttendance(scope, employee, 0.5)).rejects.toThrow()
  await expect(readEmployeeAttendance(scope, employee, -1)).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValue({ data: [], error: null })
  await expect(readEmployeeAttendance(scope, employee, 20)).resolves.toEqual([])
  expect(rpc).toHaveBeenCalledWith('attendance_employee_punches', { p_site: site, p_employee: employee, p_offset: 20 })
})

it('does not send requests with invalid IDs, demo state, or a different authenticated actor', async () => {
  await expect(readEmployeeProfile(scope, 'not-a-uuid')).rejects.toThrow()
  jest.mocked(hasPeopleDemoCookie).mockResolvedValueOnce(true)
  await expect(readEmployeeProfile(scope, employee)).rejects.toThrow('Employee data unavailable')
  expect(createClient).not.toHaveBeenCalled()
  getUser.mockResolvedValueOnce({ data: { user: { id: employee } }, error: null })
  await expect(readEmployeePayroll(scope, employee)).rejects.toThrow('Employee data unavailable')
  expect(rpc).not.toHaveBeenCalled()
})

it('accepts only dated, positive two-decimal payroll earnings and never forwards client payroll totals', async () => {
  const input = {request:actor,kind:'bonus',day:'2026-04-20',amount:10.25,description:'Referral'}
  for (const patch of [{amount:-1},{amount:0.001},{day:'2026-04-31'},{gross:100},{kind:'rate'}]) {
    await expect(addEmployeeEarning(scope,employee,{...input,...patch})).rejects.toThrow()
  }
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({data:site})
  await expect(addEmployeeEarning(scope,employee,input)).resolves.toBe(site)
  expect(rpc).toHaveBeenCalledWith('payroll_add_earning',{p_site:site,p_employee:employee,p_request:actor,p_kind:'bonus',
    p_day:'2026-04-20',p_description:'Referral',p_amount:10.25})
  rpc.mockResolvedValueOnce({data:[]})
  await expect(readEmployeeEarnings(scope,employee,0)).resolves.toEqual([])
})