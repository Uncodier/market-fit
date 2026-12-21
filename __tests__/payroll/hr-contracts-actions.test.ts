import { createClient } from '@/lib/supabase/server'
import { createContract, listContracts, readContract, reviseContract } from '@/app/hr/contracts/actions'
import { findNavigationMenuItem } from '@/app/config/navigation-areas'
import { getNavKeyForPath } from '@/lib/auth/screen-access'
import { workspaceScreenRoot } from '@/lib/navigation/workspace-screen'
import { contract } from '@/lib/payroll/contracts'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))

const scope = { site: '00000000-0000-4000-8000-000000000001', actor: '00000000-0000-4000-8000-000000000002' }
const id = '00000000-0000-4000-8000-000000000003'
const rpc = jest.fn()
const getUser = jest.fn()
const values = {
  starts: '2026-12-08', ends: null, type: 'Permanent', basis: 'hourly', rate: 20, multiplier: 1.5,
  rate_unit: 'hourly', frequency: 'biweekly', pay_lag: 31, attendance_required: true,
  withholding: 8, contribution: 6, daily: 480, weekly: null, daily_cap: null, weekly_cap: null, reason: 'Approved pay terms',
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser }, rpc } as unknown as Awaited<ReturnType<typeof createClient>>)
  getUser.mockResolvedValue({ data: { user: { id: scope.actor } }, error: null })
})

it('registers the app and its detail route under HR', () => {
  expect(findNavigationMenuItem('contracts')).toMatchObject({ area: 'hr', item: { href: '/hr/contracts' } })
  expect(getNavKeyForPath(`/hr/contracts/${id}`, new URLSearchParams())).toBe('contracts')
  expect(workspaceScreenRoot(`/hr/contracts/${id}`)).toBe('/hr/contracts')
})

it('rejects invalid input and checks the current actor before reading or writing', async () => {
  await expect(createContract(scope, id, { ...values, ends: '2026-12-01' })).rejects.toThrow()
  await expect(reviseContract(scope, id, { ...values, employee: id })).rejects.toThrow()
  await expect(readContract(scope, 'not-a-contract')).rejects.toThrow()
  getUser.mockResolvedValueOnce({ data: { user: null } }).mockResolvedValueOnce({ data: { user: { id: scope.site } } })
    .mockResolvedValueOnce({ data: { user: { id: scope.actor, is_anonymous: true } } })
  for (let attempt = 0; attempt < 3; attempt++) await expect(createContract(scope, id, values)).rejects.toThrow('unavailable')
  expect(rpc).not.toHaveBeenCalled()
})

it('uses a workspace-scoped paginated read and delegates writes to the audited payroll RPCs', async () => {
  rpc.mockResolvedValueOnce({ data: { currency: 'USD', count: 0, rows: [] } }).mockResolvedValue({ data: id })
  await listContracts(scope, { search: '  Jamie ', status: 'active', page: 3 })
  expect(rpc).toHaveBeenLastCalledWith('hr_contracts', { p_site: scope.site, p_search: 'Jamie', p_status: 'active', p_offset: 100 })
  await expect(createContract(scope, id, values)).resolves.toBe(id)
  expect(rpc).toHaveBeenLastCalledWith('payroll_assign', expect.objectContaining({ p_site: scope.site, p_employee: id, p_rate: 20,
    p_frequency: 'biweekly', p_pay_lag: 31, p_attendance_required: true, p_rate_unit: 'hourly' }))
  await expect(reviseContract(scope, id, values)).resolves.toBe(id)
  expect(rpc).toHaveBeenLastCalledWith('hr_revise_contract', expect.objectContaining({ p_site: scope.site, p_contract: id, p_rate: 20,
    p_frequency: 'biweekly', p_pay_lag: 31, p_attendance_required: true, p_rate_unit: 'hourly' }))
  expect(rpc.mock.lastCall?.[1]).not.toHaveProperty('p_employee')
})

it.each([
  { frequency: 'fortnightly' }, { pay_lag: -1 }, { pay_lag: 32 }, { pay_lag: 1.5 }, { pay_lag: '2' },
  { rate_unit: 'daily' }, { basis: 'fixed', rate_unit: 'hourly' }, { rate_unit: 'monthly' },
  { attendance_required: false }, { attendance_required: 'false' }, { attendance_required: undefined },
])('rejects invalid contract schedules before assignment or revision: %j', async override => {
  const input = { ...values, ...override }
  expect(contract.safeParse({ employee: id, ...input }).success).toBe(false)
  await expect(createContract(scope, id, input)).rejects.toThrow()
  await expect(reviseContract(scope, id, input)).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
})

it.each(['weekly', 'biweekly', 'semimonthly', 'monthly'])('keeps fixed salary independent of %s pay frequency', async frequency => {
  rpc.mockResolvedValue({ data: id })
  for (const attendance_required of [false, true]) {
    const input = { ...values, basis: 'fixed', rate_unit: 'monthly', frequency, pay_lag: undefined, attendance_required }
    await createContract(scope, id, input)
    expect(rpc).toHaveBeenLastCalledWith('payroll_assign', expect.objectContaining({ p_frequency: frequency,
      p_pay_lag: 0, p_rate_unit: 'monthly', p_attendance_required: attendance_required }))
  }
})

it('retains schedule data in both the register and detail response', async () => {
  const schedule = { basis: 'fixed', rate_unit: 'weekly', frequency: 'monthly', pay_lag: 0, attendance_required: false }
  const row = { ...values, ...schedule, id, employee_id: id, employee: 'Jamie', contract_type: 'Permanent',
    ends: '9999-12-31', status: 'active', withholding_pct: 1, contribution_pct: 0, last_employment_day: null, revisable: true }
  rpc.mockResolvedValue({ data: { currency: 'USD', count: 1, rows: [row] } })
  expect((await listContracts(scope, { search: '', status: 'all', page: 1 })).rows[0]).toMatchObject(schedule)
  expect((await readContract(scope, id)).contract).toMatchObject(schedule)
})