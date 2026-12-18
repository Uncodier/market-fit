import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { RecordsKanban } from '@/app/records/components/RecordsKanban'
import { useRecordsData } from '@/app/records/hooks/useRecordsData'
import { recordGroupingFields } from '@/app/records/lib/record-grouping-fields'
import { getRecordCategories, getRecords, resolveRelationsForSidebar, updateRecord, type RecordCategory, type RecordItem } from '@/app/records/actions'
import type { ValidatedTemplateField } from '@/app/records/lib/template-validation'

const site = { currentSite: { id: 'workspace' } }
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => site, useOptionalSite: () => site }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: translate }) }))
jest.mock('@/app/hooks/use-user-data', () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock('@/app/records/actions', () => ({ getRecords: jest.fn(), getRecordCategories: jest.fn(), updateRecord: jest.fn(),
  resolveRelationsForSidebar: jest.fn() }))
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))

const translate = (key: string) => key === 'collectionGrouping.yes' ? 'Sí' : key === 'collectionGrouping.no' ? 'No' : key
const checked = { name: 'approved', label: 'Approved', id: 'approval', type: 'boolean' }
const stage = { name: 'stage', label: 'Stage', id: 'workflow', type: 'select', options: ['A', ' B '] }
const category: RecordCategory = { id: 'cat', site_id: 'workspace', name: 'Orders', template_fields: [checked, stage],
  description: null, icon: null, created_at: '2026-12-01T01:00:00Z', updated_at: '2026-12-01T02:00:00Z' }
const row: RecordItem = { id: 'a', title: 'Order A', description: null, site_id: category.site_id, category_id: category.id, category,
  relations: {}, data: { approved: false, stage: 'A', expense: 7 }, status: 'draft', created_at: category.created_at, updated_at: category.updated_at }
const rows = [row, { ...row, id: 'b', title: 'Order B', data: { approved: true, stage: ' B ' } },
  { ...row, id: 'c', title: 'Order C', data: {} }]
const props = { sortBy: 'newest' as const, onRecordClick: jest.fn(), onUpdateRecordStatus: jest.fn(), kanbanPagination: {},
  onLoadMore: jest.fn(), totalCounts: {}, selectedRecords: new Set<string>(), onToggleRecordSelection: jest.fn() }
const handle = (id: string) => document.querySelector<HTMLElement>(`[data-rfd-drag-handle-draggable-id="${id}"]`)
const column = (key: string) => document.querySelector<HTMLElement>(`[data-rfd-droppable-id="${key}"]`)!

// JSDOM has no layout. Supply only column/card geometry; use the real @hello-pangea/dnd
// keyboard sensor, responders, clickable card, property editor and document save pipeline.
function setupLayout() {
  Object.defineProperties(document.documentElement, {
    clientWidth: { configurable: true, value: 1600 }, clientHeight: { configurable: true, value: 900 },
  })
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const group = this.closest('[data-rfd-droppable-id]')
    const index = Array.from(document.querySelectorAll('[data-rfd-droppable-id]')).indexOf(group!)
    const x = index < 0 ? 0 : index * 280
    const card = this.closest('[data-rfd-draggable-id]')
    const y = card ? 50 + 60 * Array.from(group!.querySelectorAll('[data-rfd-draggable-id]')).indexOf(card) : 50
    const width = group ? 250 : 1500, height = card ? 54 : 450
    return { x, y, width, height, left: x, right: x + width, top: y, bottom: y + height, toJSON: () => ({}) }
  })
}

async function keyboardDrop(id = 'a', key: number | null = 39) {
  const grip = handle(id)!
  grip.focus()
  fireEvent.keyDown(grip, { keyCode: 32 })
  await waitFor(() => expect(grip.closest('[data-rfd-draggable-id]')).toHaveStyle({ position: 'fixed' }))
  if (key !== null) fireEvent.keyDown(grip, { keyCode: key })
  await act(async () => { fireEvent.keyDown(grip, { keyCode: 32 }) })
  // No CSS animations run in JSDOM (notably, settling a card into its original slot).
  const card = grip.closest<HTMLElement>('[data-rfd-draggable-id]')
  if (card?.style.position === 'fixed') {
    const end = Object.assign(new Event('transitionend', { bubbles: true }), { propertyName: 'transform' })
    await act(async () => { fireEvent(card, end) })
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  site.currentSite.id = 'workspace'
  setupLayout()
  jest.mocked(getRecordCategories).mockResolvedValue({ categories: [category], error: null })
  jest.mocked(getRecords).mockResolvedValue({ records: rows, error: null })
})
afterEach(() => {
  jest.restoreAllMocks()
  Reflect.deleteProperty(document.documentElement, 'clientWidth')
  Reflect.deleteProperty(document.documentElement, 'clientHeight')
})

function Board({ fieldIndex }: { fieldIndex: number }) {
  const { categories, records, saveRecordProperty } = useRecordsData(site.currentSite.id)
  const field = recordGroupingFields(categories[0], translate, saveRecordProperty)[fieldIndex]
  return <RecordsKanban {...props} records={records} groupBy={field} onSaveProperty={saveRecordProperty} />
}

it('keeps a grant-only card navigable but not draggable, selectable or editable', async () => {
  jest.mocked(getRecords).mockResolvedValue({ records: [{ ...rows[0], record_can_edit: false }, ...rows.slice(1)], error: null })
  render(<Board fieldIndex={0} />)
  const open = await screen.findByRole('button', { name: 'Open record: Order A' })
  expect(handle('a')).toBeNull()
  expect(screen.getByRole('checkbox', { name: 'Select Order A' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Edit properties for Order A' })).toBeNull()
  expect(handle('b')).not.toBeNull()
  fireEvent.click(open)
  expect(props.onRecordClick).toHaveBeenCalledWith('a', expect.any(Array))
})

it.each([
  [0, 'value:No', 'value:S%C3%AD', { ...row.data, approved: true }],
  [1, 'value:A', 'value:B', { ...row.data, stage: ' B ' }],
] as const)('moves property %i with its actual version and raw typed value', async (fieldIndex, before, after, data) => {
  jest.mocked(updateRecord).mockResolvedValue({ record: { ...row, data, updated_at: '2026-12-02T00:00:00Z' } })
  render(<Board fieldIndex={fieldIndex} />)
  await screen.findByText('Order A')
  expect(column(before)).toContainElement(handle('a'))
  await keyboardDrop()
  await waitFor(() => expect(updateRecord).toHaveBeenCalledWith(row.id, { data }, row.updated_at))
  await waitFor(() => expect(within(column(after)).getByText('Order A')).toBeVisible())
  expect(props.onUpdateRecordStatus).not.toHaveBeenCalled()
  expect(props.onRecordClick).not.toHaveBeenCalled()
})

it('retains the source card and displays the rejected write rather than reporting a move', async () => {
  jest.mocked(updateRecord).mockResolvedValue({ error: 'Permission denied' })
  render(<Board fieldIndex={0} />)
  await screen.findByText('Order A')
  await keyboardDrop()
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Permission denied'))
  expect(column('value:No')).toContainElement(handle('a'))
  expect(toast.success).not.toHaveBeenCalled()
})

it('keeps native status dragging separate from selection, editing and opening the card', async () => {
  render(<RecordsKanban {...props} records={rows} onSaveProperty={jest.fn()} />)
  const card = within(column('draft').querySelector<HTMLElement>('[data-rfd-draggable-id="a"]')!)
  const properties = card.getByRole('button', { name: 'Edit properties for Order A' })
  expect(handle('a')).not.toContainElement(properties)
  fireEvent.click(properties)
  expect(screen.getByText('Record properties')).toBeVisible()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  fireEvent.click(card.getByRole('checkbox'))
  expect(props.onToggleRecordSelection).toHaveBeenCalledWith('a')
  expect(props.onRecordClick).not.toHaveBeenCalled()
  await keyboardDrop('a', null)
  expect(props.onUpdateRecordStatus).not.toHaveBeenCalled()
  await keyboardDrop()
  await waitFor(() => expect(props.onUpdateRecordStatus).toHaveBeenCalledWith('a', 'published'))
  expect(props.onRecordClick).not.toHaveBeenCalled()
  fireEvent.click(card.getByRole('button', { name: 'Open record: Order A' }))
  expect(props.onRecordClick).toHaveBeenCalledWith('a', ['a', 'b', 'c'])
})

it('has no mutation handle for a read-only board, date grouping, stale site or demo record', () => {
  const save = jest.fn()
  const field = recordGroupingFields(category, translate, save)[0]
  const view = render(<RecordsKanban {...props} records={rows} groupBy={field} />)
  expect(handle('a')).toBeNull()
  view.rerender(<RecordsKanban {...props} records={rows} groupBy="date" onSaveProperty={save} />)
  expect(handle('a')).toBeNull()
  site.currentSite.id = 'other-site'
  view.rerender(<RecordsKanban {...props} records={rows} onSaveProperty={save} />)
  expect(handle('a')).toBeNull()
  site.currentSite.id = 'demo-habituall'
  view.rerender(<RecordsKanban {...props} records={rows.map(r => ({ ...r, site_id: site.currentSite.id }))} onSaveProperty={save} />)
  expect(handle('a')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Edit properties for Order A' })).toBeNull()
  expect(save).not.toHaveBeenCalled()
})

it('moves native category cards using their ID and cannot assign a category from another workspace', async () => {
  const target = { ...category, id: 'other', name: 'Second collection' }
  const records = [row, { ...rows[1], category: target, category_id: target.id }]
  const view = render(<RecordsKanban {...props} records={records} categories={[category, target]} groupBy="category" onSaveProperty={jest.fn()} />)
  await keyboardDrop()
  expect(props.onUpdateRecordStatus).toHaveBeenCalledWith('a', target.id)
  view.rerender(<RecordsKanban {...props} records={records} categories={[category, { ...target, site_id: 'elsewhere' }]} groupBy="category" onSaveProperty={jest.fn()} />)
  expect(handle('a')).toBeNull()
})

it('updates only the single-member relation and distinguishes unassigned from required or many-member links', async () => {
  const memberId = '786d2ae7-17c3-4be4-b423-57811b209ec2'
  const field = { id: 'owner', name: 'owner_id', type: 'relation', relationTarget: 'team_member' }
  const cat = { ...category, template_fields: [field] }
  const free = { ...row, category: cat, relations: { other: 'kept' } }
  const assigned = { ...rows[1], category: cat, relations: { ...free.relations, owner_id: memberId } }
  jest.mocked(resolveRelationsForSidebar).mockResolvedValue({ [`team_member:${memberId}`]: 'Reviewer' })
  const save = jest.fn().mockResolvedValue({})
  const board = (records: RecordItem[]) => <RecordsKanban {...props} groupBy="team_member" records={records} onSaveProperty={save} />
  const view = render(board([free, assigned]))
  await screen.findByRole('heading', { name: 'Reviewer' })
  await keyboardDrop()
  expect(save).toHaveBeenCalledWith(free, { relations: { other: 'kept', owner_id: memberId } })
  await keyboardDrop('b', 37)
  expect(save).toHaveBeenLastCalledWith(assigned, { relations: { other: 'kept' } })
  for (const definition of [{ ...field, required: true }, { ...field, relationCardinality: 'many' as const }, { ...field, hidden: true }]) {
    await act(async () => { view.rerender(board([free, { ...assigned, category: { ...cat, template_fields: [definition] } }])) })
    expect(handle('b')).toBeNull()
  }
  expect(props.onUpdateRecordStatus).not.toHaveBeenCalled()
})

it('disables groups made from distinct raw values with the same caption rather than guessing the target', () => {
  const cat = { ...category, template_fields: [{ ...stage, options: ['A', 'B', ' B '] }] }
  const records = rows.map((r, i) => ({ ...r, category: cat, data: { stage: ['A', 'B', ' B '][i] } }))
  const save = jest.fn()
  render(<RecordsKanban {...props} records={records} groupBy={recordGroupingFields(cat, translate, save)[0]} onSaveProperty={save} />)
  expect(within(column('value:B')).getAllByRole('checkbox')).toHaveLength(2)
  expect(handle('a')).toBeNull()
  expect(save).not.toHaveBeenCalled()
})

it.each([stage, checked])('allows optional but not required $type clears; rejects unknown values and mismatched templates', async field => {
  function fixture(f: ValidatedTemplateField) {
    const save = jest.fn().mockResolvedValue({})
    const cat = { ...category, template_fields: [f] }
    const item = { ...row, category: cat }
    const move = recordGroupingFields(cat, translate, save)[0].move!
    return { save, item, move }
  }
  const { save, item, move } = fixture(field)
  await move.save(item, null)
  expect(save).toHaveBeenCalledWith(item, { data: { ...row.data, [field.name]: null } })
  for (const invalid of [{ ...item, category_id: 'other' }, { ...item, site_id: 'demo-habituall' },
    { ...item, updated_at: '' }, { ...item, category: { ...category, template_fields: [{ ...field, hidden: true }] } },
    { ...item, data: { [field.name]: 'unknown' } }]) {
    expect(move.canMove!(invalid)).toBe(false)
    await expect(move.save(invalid, null)).rejects.toThrow()
  }
  await expect(move.save(item, 'unknown')).rejects.toThrow()
  expect(save).toHaveBeenCalledTimes(1)
  const required = fixture({ ...field, required: true })
  expect(required.move.allowClear).toBe(false)
  await expect(required.move.save(required.item, null)).rejects.toThrow()
  expect(required.save).not.toHaveBeenCalled()
})

it('never replaces multiple selections with a scalar on a board move', async () => {
  const multi = { ...category, template_fields: [{ ...stage, multiple: true }] }
  const save = jest.fn()
  expect(recordGroupingFields(multi, translate, save)).toEqual([])
  const staleMove = recordGroupingFields(category, translate, save)[1].move!
  await expect(staleMove.save({ ...row, category: multi }, ' B ')).rejects.toThrow()
  expect(save).not.toHaveBeenCalled()
})