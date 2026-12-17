import { act, renderHook } from '@testing-library/react'
import type { DropResult } from '@hello-pangea/dnd'
import { useKanbanView } from '@/app/components/use-kanban-view'
import type { Lead } from '@/app/leads/types'

jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' } }) }))
jest.mock('@/app/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'user' } }) }))
jest.mock('@/app/components/use-kanban-journey-stages', () => ({ useKanbanJourneyStages: () => ({ leadJourneyStages: {} }) }))
jest.mock('@/app/leads/actions', () => ({}))
jest.mock('@/app/services/api-client-service', () => ({ apiClient: {} }))

const lead = { id: 'person', name: 'A', status: 'new' } as Lead
const event = (destination: string) => ({ reason: 'DROP', draggableId: lead.id, source: { droppableId: 'new', index: 0 },
  destination: { droppableId: destination, index: 1 } } as DropResult)

it('does not preempt attribution or show a failed status move, and rejects same-column, stale, or unauthorized drops', async () => {
  const status = jest.fn(async () => {})
  const { result, rerender } = renderHook(({ leads, write }: { leads: Lead[]; write: boolean }) => useKanbanView({
    leads, onUpdateLeadStatus: write ? status : undefined, segments: [], onLeadClick: jest.fn(),
  }), { initialProps: { leads: [lead], write: true } })
  await act(() => result.current.handleDragEnd(event('new')))
  await act(() => result.current.handleDragEnd(event('not-a-status')))
  expect(status).not.toHaveBeenCalled()
  await act(() => result.current.handleDragEnd(event('converted')))
  expect(status.mock.calls).toEqual([[lead.id, 'converted']])
  expect(result.current.leadsByStatus.new).toEqual([lead])
  status.mockRejectedValueOnce(new Error('denied'))
  await act(() => result.current.handleDragEnd(event('contacted')))
  expect(result.current.leadsByStatus.contacted).toEqual([])
  rerender({ leads: [lead], write: false })
  await act(() => result.current.handleDragEnd(event('qualified')))
  rerender({ leads: [{ ...lead, status: 'converted' }], write: true })
  await act(() => result.current.handleDragEnd(event('qualified')))
  expect(status).toHaveBeenCalledTimes(2)
  expect(result.current.leadsByStatus.converted).toHaveLength(1)
})