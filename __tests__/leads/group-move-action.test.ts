/** @jest-environment node */
import { updateLead } from '@/app/leads/mutation-actions'
import { createClient } from '@/lib/supabase/server'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/app/companies/actions', () => ({ findOrCreateCompany: jest.fn() }))
const id = '00000000-0000-4000-8000-000000000001', site_id = '00000000-0000-4000-8000-000000000002'
const segment_id = '00000000-0000-4000-8000-000000000003', version = '2026-02-04T03:00:00Z'
const rpc = jest.fn(), getUser = jest.fn(), from = jest.fn()
const relation = { eq: jest.fn(), select: jest.fn(), maybeSingle: jest.fn() }
const lead = { eq: jest.fn(), select: jest.fn(), update: jest.fn(), maybeSingle: jest.fn() }
beforeEach(() => {
  jest.resetAllMocks()
  from.mockImplementation(table => table === 'leads' ? lead : relation)
  rpc.mockResolvedValue({ data: true, error: null })
  getUser.mockResolvedValue({ data: { user: { id: 'actor' } }, error: null })
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser }, rpc, from })
  for (const fn of [lead.eq, lead.select, lead.update]) fn.mockReturnValue(lead)
  for (const fn of [relation.eq, relation.select]) fn.mockReturnValue(relation)
  relation.maybeSingle.mockResolvedValue({ data: { id: segment_id }, error: null })
  lead.maybeSingle.mockResolvedValue({ data: { id }, error: null })
})

it('checks caller capability and segment site; the RLS write must match site, lead and observed row version', async () => {
  expect(await updateLead({ id, site_id, segment_id }, version)).toEqual({ success: true })
  expect(getUser).toHaveBeenCalled()
  expect(rpc).toHaveBeenCalledWith('user_can', { p_command: 'update', p_site_id: site_id })
  expect(relation.eq.mock.calls).toEqual([['id', segment_id], ['site_id', site_id]])
  expect(lead.update).toHaveBeenCalledWith({ segment_id })
  expect(lead.eq.mock.calls).toEqual([['id', id], ['site_id', site_id], ['updated_at', version]])
  lead.maybeSingle.mockResolvedValue({ data: null, error: null })
  expect(await updateLead({ id, site_id, language: null }, version)).toHaveProperty('error')
})

it('rejects invalid patches, demo data, missing session, denied permissions and non-visible relations', async () => {
  for (const patch of [{ segment_id: 'caption' }, { origin: 'site', status: 'lost' as const }, { language: 'English' }])
    expect(await updateLead({ id, site_id, ...patch }, version)).toHaveProperty('error')
  expect(createClient).not.toHaveBeenCalled()
  jest.mocked(createClient).mockResolvedValueOnce({ _isDemo: true })
  expect(await updateLead({ id, site_id, segment_id }, version)).toHaveProperty('error')
  getUser.mockResolvedValueOnce({ data: { user: null } })
  expect(await updateLead({ id, site_id, segment_id }, version)).toHaveProperty('error')
  rpc.mockResolvedValueOnce({ data: false })
  expect(await updateLead({ id, site_id, segment_id }, version)).toHaveProperty('error')
  expect(from).not.toHaveBeenCalled()
  relation.maybeSingle.mockResolvedValueOnce({ data: null })
  expect(await updateLead({ id, site_id, segment_id }, version)).toHaveProperty('error')
  expect(lead.update).not.toHaveBeenCalled()
})