import { groupCollection, pageCollectionGroups, suggestGroupingFields, type GroupingField } from '@/lib/collections/grouping'

const field: GroupingField<unknown> = { value: 'category', label: 'Category', getValue: value => value }

describe('collection grouping suggestions', () => {
  it.each([
    [], ['A', 'B'], ['A', 'A'], ['A', 'B', 'C', 'D'],
    ['A', 'B', 'A', ...Array(12).fill(null)],
    ['A', 'B', 'A', { category: 'C' }], ['A', 'B', 'A', ['C']],
    ['A', 'B', 'A', 'person@example.com'], ['A', 'B', 'A', 'a'.repeat(81)],
    ['A', 'B', 'A', 'B\n'], ['A', 'B', 'A', 'https://example.test/'],
    [...Array.from({ length: 13 }, (_, i) => i), ...Array(100).fill(0)],
  ].map(rows => [rows] as const))('rejects unhelpful or invalid data: %j', rows => {
    expect(suggestGroupingFields(rows, [field])).toEqual([])
  })

  it('ranks by coverage and cardinality, limits suggestions, and never duplicates defaults or keys', () => {
    const rows = [0, 1, 2, 3, 4, 5]
    const make = (value: string, getValue = (n: number): unknown => n % 2): GroupingField<number> => ({ value, label: value, getValue })
    const fields = [make('sparse', n => n < 3 ? n % 2 : null), make('medium', n => n % 3),
      ...['default', 'a', 'a', 'b', 'c', 'd', 'e', 'f', 'g'].map(key => make(key))]
    expect(suggestGroupingFields(rows, fields, ['default']).map(f => f.value)).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
    expect(suggestGroupingFields(rows, fields.slice(0, 2)).map(f => f.value)).toEqual(['medium', 'sparse'])
  })

  it('partitions every row exactly once, keeps input order within groups and puts missing last', () => {
    const rows = [null, ' B ', 'A', false, 0, ' B', 'Not set', '', '__proto__']
    const buckets = groupCollection(rows, field)
    expect(buckets.find(g => g.label === 'B')?.rows).toEqual([' B ', ' B'])
    expect(buckets.find(g => g.label === '0')?.rows).toEqual([0])
    expect(buckets.find(g => g.label === 'No')?.rows).toEqual([false])
    expect(buckets.at(-1)).toEqual({ key: 'missing', label: 'Not set', rows: [null, ''] })
    expect(buckets.filter(g => g.label === 'Not set')).toHaveLength(2)
    expect(new Set(buckets.map(g => g.key)).size).toBe(buckets.length)
    expect(buckets.flatMap(g => g.rows)).toHaveLength(rows.length)
  })

  it('repeats the header with its full count when a group crosses a page boundary', () => {
    const groups = groupCollection(['A', 'B', 'A', 'A', null], field)
    expect(pageCollectionGroups(groups, 2, 2).map(group => [group.label, group.count, group.rows]))
      .toEqual([['A', 3, ['A']], ['B', 1, ['B']]])
    expect(pageCollectionGroups(groups, 4, 2).map(group => group.rows)).toEqual([[null]])
    expect(pageCollectionGroups(groups, 6, 2)).toEqual([])
  })
})