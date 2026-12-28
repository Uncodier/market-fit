/** @jest-environment node */
import { revalidatePath, revalidateTag } from 'next/cache'
import { after } from 'next/server'
import { requireRowEdit } from '@/lib/permissions/require-row-edit'
import { assertInternalShipment } from '@/lib/marketplace/mutation-guards'
import { updateCatalogAvailability } from '@/app/catalog/actions'
import { assignShipmentCourier, updateShipmentTracking } from '@/app/shipments/actions'

jest.mock('server-only', () => ({}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }))
jest.mock('next/server', () => ({ after: jest.fn() }))
jest.mock('@/lib/permissions/require-row-edit', () => ({ requireRowEdit: jest.fn() }))
jest.mock('@/lib/marketplace/mutation-guards', () => ({ assertInternalShipment: jest.fn() }))
const revision = '2026-12-16T13:00:00Z'
function database() {
  const q = { update: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    is: jest.fn().mockReturnThis(), single: jest.fn().mockResolvedValue({ data: { id: 'row' } }),
    maybeSingle: jest.fn().mockResolvedValue({ data: null }) }
  jest.mocked(requireRowEdit).mockResolvedValue({ from: jest.fn(() => q) })
  return q
}
beforeEach(() => jest.clearAllMocks())
it('changes only availability mode on an active catalog item in the same site and revision', async () => {
  const q = database()
  await expect(updateCatalogAvailability('site', 'row', { availability_mode: 'inventory' }, revision)).resolves.toEqual({ data: { id: 'row' }, variants: [] })
  expect(q.update).toHaveBeenCalledWith({ availability_mode: 'inventory', updated_at: expect.any(String) })
  expect(q.eq.mock.calls).toEqual([['id','row'],['site_id','site'],['status','active'],['updated_at',revision]])
})
it.each(['error response', 'rejection', 'success'])('handles a variant cascade %s after one confirmed parent write', async outcome => {
  const parent = database()
  const saved = { id: 'row', availability_status: 'unavailable', availability_mode: 'manual' }
  parent.single.mockResolvedValue({ data: saved, error: null })
  const child = { ...saved, id: 'child', site_id: 'site', updated_at: revision }
  const variants = { update: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), select: jest.fn() }
  if (outcome === 'rejection') variants.select.mockRejectedValueOnce(new Error('Connection lost'))
  else variants.select.mockResolvedValueOnce({ data: [child], error: outcome === 'success' ? null : { message: 'Denied' } })
  const from = jest.fn().mockReturnValueOnce(parent).mockReturnValueOnce(variants)
  jest.mocked(requireRowEdit).mockResolvedValue({ from })

  const result = await updateCatalogAvailability('site', 'row', { availability_mode: 'manual' }, revision)
  if (outcome === 'success') expect(result).toEqual({ data: saved, variants: [child] })
  else expect(result).toEqual({ parentSaved: true, error: expect.stringMatching(/parent.*saved.*variant.*not confirmed.*refresh/i) })
  expect(from.mock.calls).toEqual([['catalog_items'], ['catalog_items']])
  expect(parent.update).toHaveBeenCalledTimes(1)
  expect(variants.update.mock.calls).toEqual([[{ availability_mode: 'manual', availability_status: 'unavailable' }]])
  expect(variants.eq.mock.calls).toEqual([['parent_id','row'], ['site_id','site']])
  expect(revalidatePath).not.toHaveBeenCalled()
  const [invalidate] = jest.mocked(after).mock.calls[0]
  if (typeof invalidate === 'function') await invalidate()
  expect(jest.mocked(revalidatePath).mock.calls).toEqual([['/catalog'], ['/pos']])
  expect(jest.mocked(revalidateTag).mock.calls).toEqual([['shop:site', 'max'], ['pdp:row', 'max']])
})

it('does not cascade or claim a partial save when the parent write conflicts', async () => {
  const q = database()
  q.single.mockResolvedValue({ data: null, error: { message: 'Conflict' } })
  await expect(updateCatalogAvailability('site', 'row', { availability_status: 'unavailable' }, revision)).resolves.toEqual({ error: 'Conflict' })
  expect(q.update).toHaveBeenCalledTimes(1)
  expect(after).not.toHaveBeenCalled()
  expect(revalidatePath).not.toHaveBeenCalled()
  expect(revalidateTag).not.toHaveBeenCalled()
})
it('keeps the shipment tracking number intact and reports conflicts and provider-owned destinations', async () => {
  const q = database()
  q.single.mockResolvedValue({ data: null, error: { message: 'Version mismatch' } })
  await expect(updateShipmentTracking('site', 'row', { carrier: 'Carrier B' }, revision)).resolves.toEqual({ error: 'Version mismatch' })
  expect(q.update).toHaveBeenCalledWith({ carrier: 'Carrier B', updated_at: expect.any(String) })
  expect(q.eq).toHaveBeenCalledWith('updated_at', revision)
  expect(q.is).toHaveBeenCalledWith('metadata->marketplace', null)
  jest.mocked(assertInternalShipment).mockRejectedValueOnce(new Error('Provider owned'))
  await expect(assignShipmentCourier('site', 'row', null, revision)).resolves.toEqual({ error: 'Provider owned' })
  expect(q.update).toHaveBeenCalledTimes(1)
})
it('requires the target courier to be a verified active member or owner', async () => {
  const q = database()
  await expect(assignShipmentCourier('site','row','00000000-0000-4000-8000-000000000001',revision)).resolves.toHaveProperty('error')
  expect(q.update).not.toHaveBeenCalled()
})