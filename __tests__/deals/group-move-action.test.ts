import { updateDeal } from '@/app/deals/actions'
import { createClient } from '@/lib/supabase/client'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('@/app/companies/actions', () => ({ findOrCreateCompany: jest.fn() }))
const id = '00000000-0000-4000-8000-000000000001', site_id = '00000000-0000-4000-8000-000000000002'
const company_id = '00000000-0000-4000-8000-000000000003', version = '2026-02-04T03:00:00Z'
const input = { id, site_id, company_id }, rpc = jest.fn(), from = jest.fn()
const query = { eq: jest.fn(), in: jest.fn(), is: jest.fn(), select: jest.fn(), update: jest.fn(), single: jest.fn() }
const company = { eq: jest.fn(), select: jest.fn(), maybeSingle: jest.fn() }
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(createClient).mockReturnValue({ from, rpc } as unknown as ReturnType<typeof createClient>)
  from.mockImplementation(table => table === 'deals' ? query : company)
  for (const fn of [query.eq, query.in, query.is, query.select, query.update]) fn.mockReturnValue(query)
  for (const fn of [company.eq, company.select]) fn.mockReturnValue(company)
  company.maybeSingle.mockResolvedValue({ data: { id: company_id } })
  rpc.mockResolvedValue({ data: true })
  query.single.mockResolvedValue({ data: input, error: null })
})

it('updates only company_id with RLS, conditioned on site, current version, open stage/status and no linked commerce', async () => {
  expect(await updateDeal(input, version)).toEqual({ deal: input, error: null })
  expect(from.mock.calls).toEqual([['companies'], ['deals']])
  expect(rpc).toHaveBeenCalledWith('user_can', { p_site_id: site_id, p_command: 'update' })
  expect(company.eq).toHaveBeenCalledWith('id', company_id)
  expect(query.update.mock.calls).toEqual([[{ company_id }]])
  expect(query.eq.mock.calls).toEqual([['id', id], ['site_id', site_id], ['updated_at', version], ['status', 'open']])
  expect(query.in).toHaveBeenCalledWith('stage', ['prospecting', 'qualification', 'proposal', 'negotiation'])
  expect(query.is.mock.calls).toEqual([['sales_order_id', null], ['accepted_quotation_id', null]])
  query.single.mockResolvedValue({ data: null, error: { code: 'PGRST116' } })
  expect(await updateDeal(input, version)).toHaveProperty('error', expect.any(String))
})

it('denies missing permissions, invisible companies, and unexpected deal fields without touching a deal', async () => {
  for (const patch of [{ company_id: 'caption' }, { amount: 100 }, { status: 'won' as const }])
    expect(await updateDeal({ ...input, ...patch }, version)).toHaveProperty('error', expect.any(String))
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({ data: false })
  expect(await updateDeal(input, version)).toHaveProperty('error', expect.any(String))
  expect(from).not.toHaveBeenCalled()
  company.maybeSingle.mockResolvedValueOnce({ data: null })
  expect(await updateDeal(input, version)).toHaveProperty('error', expect.any(String))
  expect(query.update).not.toHaveBeenCalled()
})