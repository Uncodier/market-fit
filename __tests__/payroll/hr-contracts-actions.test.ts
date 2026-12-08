import { createClient } from '@/lib/supabase/server'
import { createContract, listContracts, readContract, reviseContract } from '@/app/hr/contracts/actions'
import { findNavigationMenuItem } from '@/app/config/navigation-areas'
import { getNavKeyForPath } from '@/lib/auth/screen-access'
import { workspaceScreenRoot } from '@/lib/navigation/workspace-screen'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))

const scope = { site: '00000000-0000-4000-8000-000000000001', actor: '00000000-0000-4000-8000-000000000002' }
const id = '00000000-0000-4000-8000-000000000003'
const rpc = jest.fn()
const getUser = jest.fn()
const values = {
  starts: '2026-12-08', ends: null, type: 'Permanent', basis: 'hourly', rate: 20, multiplier: 1.5,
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
  expect(rpc).toHaveBeenLastCalledWith('payroll_assign', expect.objectContaining({ p_site: scope.site, p_employee: id, p_rate: 20 }))
  await expect(reviseContract(scope, id, values)).resolves.toBe(id)
  expect(rpc).toHaveBeenLastCalledWith('hr_revise_contract', expect.objectContaining({ p_site: scope.site, p_contract: id, p_rate: 20 }))
  expect(rpc.mock.lastCall?.[1]).not.toHaveProperty('p_employee')
})