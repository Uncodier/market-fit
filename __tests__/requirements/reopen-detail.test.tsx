import { createRequirementDetailActions } from '@/app/requirements/[id]/requirement-detail-actions'
import type { RequirementState } from '@/app/requirements/[id]/use-requirement-state'
import { updateRequirement, updateRequirementStatus } from '@/app/requirements/actions'
import { toast } from 'sonner'

jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('@/app/requirements/actions', () => ({ updateRequirement: jest.fn(), updateRequirementStatus: jest.fn() }))
jest.mock('@/app/commerce/resolve-relation', () => ({ resolveRelationId: jest.fn() }))
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))

const updatedAt = '2026-12-22T00:00:00.123456Z'
const saved = '2026-12-22T00:01:00.123456Z'
const snapshot = { siteId: 'site', status: 'on-review', completionStatus: 'pending', updatedAt }
function fixture(unsavedChanges = false) {
  const load = jest.fn(async () => {})
  const push = jest.fn()
  const state = { requirement: { id: 'row', ...snapshot }, params: { id: 'row' }, router: { push },
    isBuilding: false, isSaving: false, unsavedChanges, editForm: { outsourceInstructions: 'New instructions' },
    setIsBuilding: jest.fn(), setIsSaving: jest.fn(), setIsEditing: jest.fn(), nodes: [], connections: [] }
  return { ...createRequirementDetailActions(state as unknown as RequirementState, load), state, load, push }
}
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(updateRequirementStatus).mockResolvedValue({ data: { status: 'backlog', completionStatus: 'pending', updatedAt: saved, reopened: true } })
})

it('reopens from the detail selector without rewriting the form or claiming the agent started', async () => {
  const f = fixture()
  await f.handleUpdateStatus('backlog')
  expect(updateRequirementStatus).toHaveBeenCalledWith('row', 'backlog', snapshot, false)
  expect(updateRequirement).not.toHaveBeenCalled()
  expect(f.load).toHaveBeenCalledTimes(1)
  expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('not been confirmed'))
})

it('does not discard unsaved edits on a status click; Rebuild uses the freshly saved revision', async () => {
  const f = fixture(true)
  await f.handleUpdateStatus('backlog')
  expect(updateRequirementStatus).not.toHaveBeenCalled()
  jest.mocked(updateRequirement).mockResolvedValue({ data: { id: 'row', updated_at: saved } })
  await f.handleBuildRequirement()
  expect(updateRequirement).toHaveBeenCalledTimes(1)
  expect(updateRequirementStatus).toHaveBeenCalledWith('row', 'in-progress', { ...snapshot, updatedAt: saved }, true)
  expect(f.push).toHaveBeenCalledWith('/requirements')
})

it('does not reopen against old instructions when a draft fails to save', async () => {
  const f = fixture(true)
  jest.mocked(updateRequirement).mockResolvedValue({ error: 'Stale revision' })
  await f.handleBuildRequirement()
  expect(updateRequirementStatus).not.toHaveBeenCalled()
  expect(f.push).not.toHaveBeenCalled()
  expect(toast.success).not.toHaveBeenCalled()
})

it('does not redirect, retry or claim success when the saved status cannot be confirmed', async () => {
  const f = fixture()
  jest.mocked(updateRequirementStatus).mockResolvedValue({ error: 'Reload first' })
  await f.handleBuildRequirement()
  expect(f.push).not.toHaveBeenCalled()
  expect(updateRequirementStatus).toHaveBeenCalledTimes(1)
  expect(toast.error).toHaveBeenCalledWith('Reload first')
  expect(toast.success).not.toHaveBeenCalled()
  expect(f.state.setIsBuilding).toHaveBeenLastCalledWith(false)
})