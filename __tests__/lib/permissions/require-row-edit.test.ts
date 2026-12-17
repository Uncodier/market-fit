/** @jest-environment node */
import { requireRowEdit } from '@/lib/permissions/require-row-edit'
import { createClient } from '@/lib/supabase/server'

jest.mock('server-only', () => ({}))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
const site = '00000000-0000-4000-8000-000000000001', row = '00000000-0000-4000-8000-000000000002'
it('returns only the caller-scoped client with verified update capability for that site', async () => {
  const db = { rpc: jest.fn(async () => ({ data: true, error: null })), auth: { getUser: jest.fn(async () => ({ data: { user: { id: 'u' } }, error: null })) } }
  jest.mocked(createClient).mockResolvedValue(db)
  await expect(requireRowEdit(site, row)).resolves.toBe(db)
  expect(db.rpc).toHaveBeenCalledWith('user_can', { p_site_id: site, p_command: 'update' })
  db.rpc.mockResolvedValue({ data: false, error: null })
  await expect(requireRowEdit(site, row)).rejects.toThrow('not authorized')
})
it('does not authorize an invalid ID, demo, or anonymous session', async () => {
  jest.clearAllMocks()
  await expect(requireRowEdit(site, 'not-a-row')).rejects.toThrow('Invalid')
  expect(createClient).not.toHaveBeenCalled()
  jest.mocked(createClient).mockResolvedValue({ _isDemo: true })
  await expect(requireRowEdit(site, row)).rejects.toThrow('read-only')
  const rpc = jest.fn()
  jest.mocked(createClient).mockResolvedValue({ rpc, auth: { getUser: async () => ({ data: { user: { is_anonymous: true } } }) } })
  await expect(requireRowEdit(site, row)).rejects.toThrow('not authorized')
  expect(rpc).not.toHaveBeenCalled()
})