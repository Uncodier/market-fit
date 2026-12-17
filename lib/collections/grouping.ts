/** Only supply display fields the screen already admits, never arbitrary row metadata. */
export interface GroupingField<T> {
  value: string
  label: string
  getValue: (row: T) => unknown
  move?: GroupMove<T>
}

/** Only supplied by a screen that can persist this specific field with its normal edit rules. */
export interface GroupMove<T> {
  getTarget: (row: T) => string | null | undefined
  canMove?: (row: T) => boolean
  allowClear?: boolean
  save: (row: T, target: string | null) => Promise<void>
}

export interface CollectionGroup<T> {
  key: string
  label: string
  rows: T[]
}

/** Captions can be translated or shared by multiple relations. Never reverse-map them into a write. */
export function getGroupMoveTarget<T>(group: CollectionGroup<T>, move: GroupMove<T>): string | null | undefined {
  if (!group.rows.length) return undefined
  const target = move.getTarget(group.rows[0])
  if (target === undefined || (target === null ? !move.allowClear || group.key !== 'missing' : !target.trim() || group.key === 'missing')) return undefined
  return group.rows.every(row => move.getTarget(row) === target) ? target : undefined
}

const MAX_GROUPS = 12
const MAX_SUGGESTIONS = 6
const invalid = Symbol('not categorical')

function category(value: unknown): string | null | typeof invalid {
  if (value == null) return null
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : invalid
  if (typeof value !== 'string') return invalid
  if (/[\r\n]/.test(value)) return invalid
  const text = value.trim()
  if (!text) return null
  if (text.length > 80 || /:\/\/|\S@\S|^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(text)) return invalid
  return text
}

/** Inspect loaded rows only. Reject constants, sparse fields and near-unique columns. */
export function suggestGroupingFields<T>(
  rows: readonly T[], candidates: readonly GroupingField<T>[], defaultValues: readonly string[] = [],
): GroupingField<T>[] {
  if (rows.length < 3) return []
  const seen = new Set(defaultValues)
  const matches: { field: GroupingField<T>; populated: number; distinct: number }[] = []
  for (const field of candidates) {
    if (!field.value || seen.has(field.value)) continue
    seen.add(field.value)
    const values = new Set<string>()
    let populated = 0
    let eligible = true
    for (const row of rows) {
      const value = category(field.getValue(row))
      if (value === null) continue
      if (value === invalid) { eligible = false; break }
      values.add(value)
      if (values.size > MAX_GROUPS) { eligible = false; break }
      populated++
    }
    if (eligible && populated >= rows.length / 4 && values.size >= 2 && values.size <= Math.ceil(populated / 2)) {
      matches.push({ field, populated, distinct: values.size })
    }
  }
  // Prefer coverage, then stronger repetition. Ties retain the screen's field order.
  return matches.sort((a, b) => b.populated - a.populated || a.distinct - b.distinct)
    .slice(0, MAX_SUGGESTIONS).map(match => match.field)
}

/** Partition without sorting or mutating the rows inside each group. */
export function groupCollection<T>(rows: readonly T[], field: GroupingField<T>, missingLabel = 'Not set'): CollectionGroup<T>[] {
  const groups = new Map<string, CollectionGroup<T>>()
  const missing: CollectionGroup<T> = { key: 'missing', label: missingLabel, rows: [] }
  for (const row of rows) {
    const value = category(field.getValue(row))
    if (value === null || value === invalid) { missing.rows.push(row); continue }
    let group = groups.get(value)
    if (!group) {
      // Keys may become DnD/DOM identifiers. JSON escaping also handles lone surrogates.
      group = { key: `value:${encodeURIComponent(JSON.stringify(value).slice(1, -1))}`, label: value, rows: [] }
      groups.set(value, group)
    }
    group.rows.push(row)
  }
  const result = [...groups.values()].sort((a, b) => a.label.localeCompare(b.label))
  if (missing.rows.length) result.push(missing)
  return result
}

/** Slice in display order; a section crossing a page boundary retains its header and full count. */
export function pageCollectionGroups<T>(groups: readonly CollectionGroup<T>[], start: number, size: number) {
  let offset = 0
  return groups.flatMap(group => {
    const count = group.rows.length
    const rows = group.rows.slice(Math.max(0, start - offset), Math.max(0, start + size - offset))
    offset += count
    return rows.length ? [{ ...group, rows, count }] : []
  })
}