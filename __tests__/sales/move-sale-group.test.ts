/** @jest-environment node */
import { requireAccountingAccess } from '@/app/accounting/access'
import { moveSaleGroup } from '@/app/sales/move-sale-group'

jest.mock('@/app/accounting/access', () => ({ requireAccountingAccess: jest.fn() }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
const site = '00000000-0000-4000-8000-000000000001', id = '00000000-0000-4000-8000-000000000002'
const segment = '00000000-0000-4000-8000-000000000003', revision = '2026-12-11T10:40:00.123456+00:00'
function client(segmentExists: boolean, saved = true) {
  const chain = { update: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), in: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(), maybeSingle: jest.fn().mockResolvedValue({ data: segmentExists ? { id: segment } : null }),
    single: jest.fn().mockResolvedValue({ data: saved ? { id } : null }) }
  const from = jest.fn(() => chain)
  jest.mocked(requireAccountingAccess).mockResolvedValue({ from })
  return { ...chain, from }
}
beforeEach(() => jest.clearAllMocks())
it('changes only the single classification field, scoped to the authorized workspace, manual source and loaded revision', async () => {
  const db = client(true)
  await moveSaleGroup(site, id, revision, { field: 'segment', target: segment })
  expect(requireAccountingAccess).toHaveBeenCalledWith(site, 'update')
  expect(db.from.mock.calls).toEqual([['segments'], ['sales']])
  expect(db.eq).toHaveBeenCalledWith('site_id', site)
  expect(db.eq).toHaveBeenCalledWith('id', segment)
  expect(db.eq).toHaveBeenCalledWith('updated_at', revision)
  expect(db.in).toHaveBeenCalledWith('source', ['retail', 'online'])
  expect(db.update).toHaveBeenCalledWith({ segment_id: segment, updated_at: expect.any(String) })
})
it('does not touch inaccessible segments, stale invoices, provider sources or financial data', async () => {
  const db = client(false, false)
  await expect(moveSaleGroup(site, id, revision, { field: 'segment', target: segment })).rejects.toThrow('Segment unavailable')
  expect(db.update).not.toHaveBeenCalled()
  await expect(moveSaleGroup(site, id, revision, { field: 'source', target: 'online' })).rejects.toThrow('changed')
  expect(db.update).toHaveBeenCalledTimes(1)
  await expect(moveSaleGroup(site, id, revision, { field: 'source', target: 'marketplace' as 'retail' })).rejects.toThrow('Invalid')
  expect(db.update).toHaveBeenCalledTimes(1)
})