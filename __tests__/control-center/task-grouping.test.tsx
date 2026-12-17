import type { ComponentProps } from 'react'
import type { DragDropContext } from '@hello-pangea/dnd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useSearchParams } from 'next/navigation'
import ControlCenterPage from '@/app/control-center/page'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { navigateToLead, navigateToTask } from '@/lib/navigation/navigation-helpers'
import type { ExtendedTask } from '@/app/control-center/hooks/useControlCenterData'
import { taskGroupingFields } from '@/app/control-center/task-grouping'
import { moveTaskGroup } from '@/app/control-center/move-task-group'
import { toast } from 'sonner'
import { getGroupMoveTarget, groupCollection } from '@/lib/collections/grouping'

const mockSite = { id: 'site-test' }
let mockCanUpdate = true
const mockRows: ExtendedTask[] = Array.from({ length: 12 }, (_, i) => ({
  id: `task-${i}`, site_id: mockSite.id, title: `Task ${i}`, serial_id: `TSK-00${i}`,
  status: i % 2 ? 'pending' : 'completed', description: null,
  priority: 12 - i, scheduled_date: '2026-08-02', created_at: '2026-08-01', updated_at: '2026-08-01',
  stage: i === 11 ? undefined : i % 2 ? 'awareness' : 'decision', rawStage: i === 11 ? null : i % 2 ? 'awareness' : 'decision', assigneeName: 'Sam',
  lead_id: `lead-${i}`, leadName: `Contact ${i}`, metadata: { source: i % 2 ? 'Internal' : 'Other' },
}))
const mockPagination = Object.fromEntries(['pending', 'in_progress', 'completed', 'failed', 'canceled'].map(status =>
  [status, { page: 1, hasMore: status === 'pending', isLoading: false }]))
const mockRange = jest.fn().mockResolvedValue({ data: [], error: null })
const mockRpc = jest.fn().mockResolvedValue({ error: null })
const mockUpdate = jest.fn()
const mockRefresh = jest.fn().mockResolvedValue(undefined)
const mockClient = jest.fn(() => {
  const query = { select: () => query, update: (data: unknown) => { mockUpdate(data); return query },
    eq: () => query, order: () => query, range: mockRange }
  return { from: () => query, rpc: mockRpc }
})
type DragContextProps = ComponentProps<typeof DragDropContext>
let mockDragEnd: DragContextProps['onDragEnd']
let mockDragStart: DragContextProps['onBeforeDragStart']
jest.mock('@hello-pangea/dnd', () => {
  const actual = jest.requireActual<typeof import('@hello-pangea/dnd')>('@hello-pangea/dnd')
  return { ...actual, DragDropContext: (props: DragContextProps) => {
    mockDragEnd = props.onDragEnd
    mockDragStart = props.onBeforeDragStart
    return <actual.DragDropContext {...props} />
  } }
})
jest.mock('@/utils/supabase/client', () => ({ createClient: () => mockClient() }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: () => ({ siteId: mockSite.id, capabilities: { update: mockCanUpdate } }) }))
jest.mock('@/app/control-center/move-task-group', () => ({ moveTaskGroup: jest.fn() }))
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('@/lib/navigation/navigation-helpers', () => ({ navigateToLead: jest.fn(), navigateToTask: jest.fn() }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: mockSite, isLoading: false }) }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ sidebarWidth: 256 }) }))
jest.mock('@/app/hooks/use-command-k', () => ({ useCommandK: jest.fn() }))
jest.mock('@/app/control-center/components/TaskSidebar', () => ({ TaskSidebar: () => null }))
jest.mock('@/app/control-center/hooks/useControlCenterData', () => ({
  useControlCenterData: () => ({ tasks: mockRows, categories: [], leads: [], users: [], taskTypes: [],
    taskCounts: { byCategory: {}, byType: {} }, totalCounts: { pending: 1234 }, isLoading: false,
    initialKanbanPagination: mockPagination, updateTasksCache: jest.fn(), refreshTasks: mockRefresh, refreshTask: mockRefresh, listEmpty: false }),
  enrichTasks: jest.fn(async () => []),
}))

function chooseGroup(label: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Group by' }), { key: 'Enter' })
  fireEvent.click(screen.getByRole('option', { name: label }))
}
const page = () => <LocalizationProvider preferredLocale="en"><ControlCenterPage /></LocalizationProvider>
const scroll = HTMLElement.prototype.scrollIntoView
beforeEach(() => {
  jest.clearAllMocks()
  mockCanUpdate = true
  window.history.replaceState(null, '', '/control-center')
  jest.mocked(useSearchParams).mockImplementation(() => new URLSearchParams(window.location.search) as ReturnType<typeof useSearchParams>)
  HTMLElement.prototype.scrollIntoView = jest.fn()
})
afterEach(() => { HTMLElement.prototype.scrollIntoView = scroll })

it('replaces only workflow columns, preserves card actions and restores native pagination and drop targets', async () => {
  const { container } = render(page())
  const handles = () => container.querySelectorAll('[data-rfd-drag-handle-draggable-id]')
  expect(handles()).toHaveLength(12)
  expect(screen.getByText('1234')).toBeVisible()
  chooseGroup('Stage')
  const awareness = within(screen.getByRole('region', { name: 'Awareness' }))
  expect(handles()).toHaveLength(12)
  expect(container.querySelector('[data-rfd-droppable-id="pending"]')).toBeNull()
  expect(screen.queryByText('1234')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Load More' })).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Not set' })).toHaveTextContent('Task 11')
  fireEvent.click(awareness.getByRole('button', { name: 'Contact 1' }))
  expect(navigateToLead).toHaveBeenCalledWith(expect.objectContaining({ leadId: 'lead-1' }))
  expect(navigateToTask).not.toHaveBeenCalled()
  fireEvent.click(awareness.getAllByText('S')[0])
  expect(screen.getByRole('button', { name: 'Bulk actions' })).toBeVisible()
  expect(navigateToTask).not.toHaveBeenCalled()
  fireEvent.click(awareness.getByRole('button', { name: 'Task 1' }))
  expect(navigateToTask).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task-1', origin: {
    siteId: mockSite.id, rows: [1, 3, 5, 7, 9, 0, 2, 4, 6, 8, 10, 11].map(i => mockRows[i]),
  } }))
  expect(mockClient).not.toHaveBeenCalled()
  expect(moveTaskGroup).not.toHaveBeenCalled()
  chooseGroup('Status')
  expect(handles()).toHaveLength(12)
  fireEvent.click(screen.getByRole('button', { name: 'Load More' }))
  await waitFor(() => expect(mockRange).toHaveBeenCalledWith(50, 99))
})

it('keeps status page membership by default, pages alternate groups in order, and shares the choice with the board only', () => {
  window.history.replaceState(null, '', '/control-center?view=table')
  const { rerender } = render(page())
  const pending = within(screen.getByRole('rowgroup', { name: 'Pending' }))
  fireEvent.click(pending.getByText('Task 1'))
  expect(navigateToTask).toHaveBeenCalledWith(expect.objectContaining({ origin: {
    siteId: mockSite.id, rows: [1, 3, 5, 7, 9, 0, 2, 4, 6, 8].map(i => mockRows[i]),
  } }))
  fireEvent.click(screen.getByRole('button', { name: '2' }))
  chooseGroup('Stage')
  expect(screen.getByRole('rowgroup', { name: 'Awareness' })).toHaveTextContent('Task 1')
  expect(screen.queryByText('Task 10')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '2' }))
  const row = within(screen.getByRole('rowgroup', { name: 'Decision' }))
  expect(row.getByText('Completed')).toBeVisible()
  fireEvent.click(row.getByText('Task 10'))
  expect(navigateToTask).toHaveBeenLastCalledWith(expect.objectContaining({ origin: {
    siteId: mockSite.id, rows: mockRows.slice(10),
  } }))
  expect(screen.getByRole('rowgroup', { name: 'Not set' })).toHaveTextContent('Task 11')
  expect(screen.getByText(/–/)).toHaveTextContent('11 – 12 of 12 tasks')
  window.history.replaceState(null, '', '/control-center')
  rerender(page())
  expect(screen.getByRole('region', { name: 'Decision' })).toHaveTextContent('Task 10')
  window.history.replaceState(null, '', '/control-center?view=calendar')
  rerender(page())
  expect(screen.queryByRole('combobox', { name: 'Group by' })).not.toBeInTheDocument()
})

it('accepts only native status drops and keeps the one-based reorder position and task refresh', async () => {
  const { container } = render(page())
  const drop = (droppableId: string) => act(async () => {
    await mockDragEnd({ source: { droppableId: 'pending', index: 0 }, destination: { droppableId, index: 0 },
      draggableId: 'task-1', type: 'DEFAULT', mode: 'FLUID', combine: null, reason: 'DROP' }, { announce: jest.fn() })
  })
  await drop('value:Awareness')
  expect(mockClient).not.toHaveBeenCalled()
  await drop('in_progress')
  expect(mockRpc).toHaveBeenCalledWith('reorder_task_priorities', {
    p_site_id: mockSite.id, p_task_id: 'task-1', p_status: 'in_progress', p_new_position: 1,
  })
  expect(mockUpdate).not.toHaveBeenCalled()
  expect(mockRefresh).toHaveBeenCalledTimes(1)
  expect(container.querySelector('[data-rfd-droppable-id="in_progress"]')).toHaveTextContent('Task 1')
})

const dropStage = (to: string) => act(async () => {
  const drag = { source: { droppableId: 'value:Awareness', index: 0 }, draggableId: 'task-1', type: 'DEFAULT', mode: 'FLUID' as const }
  mockDragStart!(drag)
  await mockDragEnd({ ...drag, destination: { droppableId: to, index: 0 }, combine: null, reason: 'DROP' }, { announce: jest.fn() })
})

it('persists only the stage, refreshes after success, and leaves the row in place on rejection', async () => {
  render(page())
  chooseGroup('Stage')
  await dropStage('value:Awareness')
  await dropStage('missing')
  await dropStage('completed')
  expect(moveTaskGroup).not.toHaveBeenCalled()
  jest.mocked(moveTaskGroup).mockRejectedValueOnce(new Error('Denied'))
  await dropStage('value:Decision')
  expect(mockRefresh).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalled()
  expect(screen.getByRole('region', { name: 'Awareness' })).toHaveTextContent('Task 1')
  await dropStage('value:Decision')
  expect(moveTaskGroup).toHaveBeenCalledWith(mockSite.id, 'task-1', 'stage', 'awareness', 'decision')
  expect(mockRefresh).toHaveBeenCalledTimes(1)
  expect(mockRefresh).toHaveBeenCalledWith('task-1')
  expect(mockClient).not.toHaveBeenCalled()
})

it.each(['denied', 'demo'])('does not expose a native or alternate write handle for %s access', access => {
  if (access === 'denied') mockCanUpdate = false
  else window.history.replaceState(null, '', '/control-center?client=demo-preview')
  const { container } = render(page())
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
  chooseGroup('Stage')
  expect(container.querySelector('[data-rfd-droppable-id]')).toBeNull()
  expect(screen.getByRole('region', { name: 'Decision' })).toHaveTextContent('Task 0')
  expect(moveTaskGroup).not.toHaveBeenCalled()
})

it('only admits named task dimensions and resolves related labels without falling back to IDs', () => {
  const fields = taskGroupingFields(key => key, [{ id: 'cat', name: 'Sales' }])
  expect(fields.map(field => field.value)).toEqual(['stage', 'assignee', 'type', 'category', 'lead'])
  const task = { ...mockRows[0], category_id: 'cat', assigneeName: undefined, assignee: 'internal-id' }
  expect(fields.find(field => field.value === 'category')!.getValue(task)).toBe('Sales')
  expect(fields.find(field => field.value === 'category')!.getValue({ ...task, category_id: 'archived' })).toBeUndefined()
  expect(fields.find(field => field.value === 'assignee')!.getValue(task)).toBeUndefined()
})

it('uses raw choices and IDs, never a missing/ambiguous caption or a derived category', async () => {
  const save = jest.fn()
  const fields = taskGroupingFields(() => 'Translated label', [], { siteId: mockSite.id, save })
  const stage = fields[0].move!, assignee = fields[1].move!, type = fields[2].move!, lead = fields[4].move!
  expect(fields[3].move).toBeUndefined()
  const a = '11111111-0000-4000-8000-000000000001', b = '11111111-0000-4000-8000-000000000002'
  const row = { ...mockRows[0], lead_id: a, leadName: 'Contact', assignee: a, type: 'website_visit' }
  await type.save(row, 'email')
  await lead.save(row, b)
  await assignee.save(row, null)
  expect(save.mock.calls).toEqual([[row.id, 'type', 'website_visit', 'email'], [row.id, 'lead_id', a, b], [row.id, 'assignee', a, null]])
  expect(getGroupMoveTarget(groupCollection([row, { ...row, lead_id: b }], fields[4])[0], lead)).toBeUndefined()
  expect(lead.getTarget({ ...row, leads: { id: b, name: 'Other' } })).toBeUndefined()
  expect(lead.getTarget({ ...row, leadName: undefined })).toBeUndefined()
  expect(assignee.getTarget({ ...row, assignee: undefined })).toBeUndefined()
  expect(stage.getTarget({ ...row, rawStage: 'unknown', stage: undefined })).toBeUndefined()
  expect(type.getTarget({ ...row, type: 'workflow_internal' })).toBeUndefined()
  expect(type.getTarget({ ...row, site_id: 'previous-site' })).toBeUndefined()
})