/** @jest-environment node */
import { moveRequirementGroup } from '@/app/requirements/move-requirement-group'
import { moveCampaignGroup } from '@/app/campaigns/actions/campaigns/move'
import { moveContentGroup } from '@/app/content/move-content-group'
import { readLocationRestrictionState } from '@/lib/permissions/location-boundary'
import { requireRowEdit } from '@/lib/permissions/require-row-edit'
import { requestServerVoiceAgentResync } from '@/app/agents/server-voice-sync'

jest.mock('@/lib/permissions/require-row-edit', () => ({ requireRowEdit: jest.fn() }))
jest.mock('@/lib/permissions/location-boundary', () => ({ readLocationRestrictionState: jest.fn() }))
jest.mock('@/app/agents/server-voice-sync', () => ({ requestServerVoiceAgentResync: jest.fn() }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
const revision = '2026-12-16T12:23:45+00:00'
function fixture(permitted: boolean, saved: boolean) {
  const q = { eq: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), update: jest.fn().mockReturnThis(),
    single: jest.fn(async () => ({ data: saved ? { id: 'row' } : null, error: null })) }
  const db = { from: jest.fn(() => q) }
  if (permitted) jest.mocked(requireRowEdit).mockResolvedValue(db)
  else jest.mocked(requireRowEdit).mockRejectedValue(new Error('Not authorized'))
  return q
}
beforeEach(() => jest.clearAllMocks())
it('moves the editable requirement priority only if its previous priority and completion lock still match', async () => {
  const q = fixture(true, true)
  await moveRequirementGroup('site', 'row', 'priority', 'medium', 'high')
  expect(requireRowEdit).toHaveBeenCalledWith('site', 'row')
  expect(q.eq.mock.calls).toEqual([['site_id', 'site'], ['id', 'row'], ['priority', 'medium'], ['completion_status', 'pending']])
  expect(q.update).toHaveBeenCalledWith({ priority: 'high', updated_at: expect.any(String) })
  await expect(moveRequirementGroup('site', 'row', 'priority', 'medium', 'Alta')).rejects.toThrow('Invalid')
  expect(q.update).toHaveBeenCalledTimes(1)
})
it('does not overwrite an inaccessible or concurrently edited campaign, or trigger sync on failure', async () => {
  const denied = fixture(false, false)
  await expect(moveCampaignGroup('site', 'row', 'status', 'pending', revision)).rejects.toThrow('authorized')
  expect(denied.update).not.toHaveBeenCalled()
  const q = fixture(true, false)
  await expect(moveCampaignGroup('site', 'row', 'status', 'pending', revision)).rejects.toThrow('changed')
  expect(q.eq).toHaveBeenCalledWith('updated_at', revision)
  expect(q.eq).toHaveBeenCalledWith('site_id', 'site')
  expect(requestServerVoiceAgentResync).not.toHaveBeenCalled()
  fixture(true, true)
  await moveCampaignGroup('site', 'row', 'type', 'outbound', revision)
  expect(requestServerVoiceAgentResync).toHaveBeenCalledWith('site')
})

it('never edits content for restricted locations, missing relations, or invalid ratings', async () => {
  const q = fixture(true, true)
  jest.mocked(readLocationRestrictionState).mockResolvedValueOnce(true).mockResolvedValue(false)
  await expect(moveContentGroup('site', 'row', revision, 'rating', '2')).rejects.toThrow('unavailable')
  await expect(moveContentGroup('site', 'row', revision, 'campaign', 'Translated name')).rejects.toThrow('relation')
  await expect(moveContentGroup('site', 'row', revision, 'rating', '6')).rejects.toThrow('Invalid')
  expect(q.update).not.toHaveBeenCalled()
  await moveContentGroup('site', 'row', revision, 'rating', '0')
  expect(q.update).toHaveBeenCalledWith({ performance_rating: 0, updated_at: expect.any(String) })
  expect(q.eq).toHaveBeenCalledWith('updated_at', revision)
})