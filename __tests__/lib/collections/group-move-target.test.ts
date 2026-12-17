import { getGroupMoveTarget, groupCollection, type GroupMove } from '@/lib/collections/grouping'

type Row = { id: string | null; caption: string | null }
const group = (rows: Row[]) => groupCollection(rows, { value: 'owner', label: 'Owner', getValue: row => row.caption })[0]
const move: GroupMove<Row> = { getTarget: row => row.id, save: jest.fn(), allowClear: true }
it('resolves a unanimous raw destination and refuses duplicate names with different IDs', () => {
  expect(getGroupMoveTarget(group([{ id: '1', caption: 'Jules' }, { id: '1', caption: 'Jules' }]), move)).toBe('1')
  expect(getGroupMoveTarget(group([{ id: '1', caption: 'Jules' }, { id: '2', caption: 'Jules' }]), move)).toBeUndefined()
})
it('never treats a hidden relation or a displayed literal as permission to clear a field', () => {
  const empty = group([{ id: null, caption: null }])
  expect(getGroupMoveTarget(empty, move)).toBeNull()
  expect(getGroupMoveTarget(empty, { ...move, allowClear: false })).toBeUndefined()
  expect(getGroupMoveTarget(group([{ id: 'private-id', caption: null }]), move)).toBeUndefined()
  expect(getGroupMoveTarget(group([{ id: null, caption: 'Not set' }]), move)).toBeUndefined()
})