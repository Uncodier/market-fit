import type { RecordCategory } from "../actions"

export type SaveSidebarOrder = (siteId: string, parentId: string | null, expectedIds: string[], orderedIds: string[]) => Promise<{ error?: string }>

const compare = (a: string, b: string) => a < b ? -1 : Number(a > b)

export function groupSidebarCategories(categories: RecordCategory[]) {
  const groups = new Map<string | null, RecordCategory[]>()
  for (const category of categories) {
    const key = category.parent_category_id ?? null
    const group = groups.get(key)
    if (group) group.push(category)
    else groups.set(key, [category])
  }
  // PostgREST emits UTC timestamps with optional fractional seconds. Compare full precision,
  // including the exact-second case, to match the RPC's created_at, id tie breakers.
  const timestamp = (value: string | null) => value?.replace(/(?:Z|\+00:00)$/, "") ?? "\uffff"
  for (const group of groups.values()) group.sort((a, b) =>
    (a.sidebar_position ?? Infinity) - (b.sidebar_position ?? Infinity) ||
    compare(timestamp(a.created_at), timestamp(b.created_at)) || compare(a.id, b.id))
  return groups
}