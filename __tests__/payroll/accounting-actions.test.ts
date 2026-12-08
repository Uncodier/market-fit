/** @jest-environment node */
import { configurePayrollAccounts, getPayrollAccounting, lockPayrollPeriod, postPayrollJournals } from '@/app/payroll/accounting/actions'
import { createClient } from '@/lib/supabase/server'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
const context = { actor: '00000000-0000-4000-8000-000000000001', site: '00000000-0000-4000-8000-000000000002' }
const run = '00000000-0000-4000-8000-000000000003'
const mapping = { gross:'6001',employer:'6002',wages:'2401',withholding:'2402',contribution:'2403',cash:'1010' }
const rpc = jest.fn(), getUser = jest.fn()
beforeEach(() => {
  jest.resetAllMocks()
  ;(createClient as jest.Mock).mockResolvedValue({ auth: { getUser }, rpc })
  getUser.mockResolvedValue({ data: { user: { id: context.actor } } })
})

it('accepts only source identity for posting and returns only journal links', async () => {
  await expect(postPayrollJournals(context, { id:run, amount:10 })).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
  const links = { accrual:run, settlements:[context.site] }
  rpc.mockResolvedValue({ data: links })
  expect(await postPayrollJournals(context,run)).toEqual(links)
  expect(createClient).toHaveBeenCalledWith(true)
  expect(rpc).toHaveBeenCalledWith('payroll_post_journals',{ p_site:context.site, p_run:run })
  rpc.mockResolvedValue({ data: { ...links,employee:'Private' } })
  await expect(postPayrollJournals(context,run)).rejects.toThrow()
})

it('validates the lock and mapping rather than passing through arbitrary ledger fields', async () => {
  await expect(lockPayrollPeriod(context,'2024-02-30')).rejects.toThrow()
  await expect(configurePayrollAccounts(context,{ ...mapping,lines:[] })).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValue({ data:null }); await configurePayrollAccounts(context,mapping)
  expect(rpc).toHaveBeenCalledWith('payroll_configure_accounts',{ p_site:context.site,p_mapping:mapping })
  const settings = { mapping,lockedThrough:'2024-01-31' }
  rpc.mockResolvedValue({ data:settings }); expect(await getPayrollAccounting(context)).toEqual(settings)
})

it('rejects changed and anonymous sessions before calling the RPC', async () => {
  for (const user of [{ id:run },{ id:context.actor,is_anonymous:true },null]) {
    getUser.mockResolvedValue({ data:{ user } }); await expect(postPayrollJournals(context,run)).rejects.toThrow('access required')
  }
  expect(rpc).not.toHaveBeenCalled()
})
