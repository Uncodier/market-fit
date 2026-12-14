import { relationFieldTargetKey, type RelationFieldTarget } from "./relation-target"
import { canonicalRecordId } from "./record-uuid"

export type RelationCardinality = "one" | "many"
export type RecordRelationValue = string | string[] | null
export const MAX_RELATION_IDS = 100

/** Only call after validation. Never deduplicate/repair an invalid submission,
 * reinterpret an opaque key, or change a retained scalar's exact RLS value. */
export function canonicalRelationWrites(fields: Array<RelationFieldTarget & { name: string; hidden?: boolean }>,
  values: Record<string, unknown>, previous: Record<string, unknown> = {}) {
  const next = { ...values }
  for (const field of fields) {
    if (field.hidden || field.type !== "relation" || !Object.hasOwn(values, field.name)) continue
    const value = values[field.name]
    const old = previous[field.name]
    if (typeof value === "string") {
      const id = canonicalRecordId(value)
      next[field.name] = typeof old === "string" && canonicalRecordId(old) === id ? old : id
    } else if (Array.isArray(value) && JSON.stringify(value) !== JSON.stringify(old)) {
      next[field.name] = value.map(canonicalRecordId)
    }
  }
  return next
}

/** Compare persisted empty JSON exactly; a malformed or populated value must
 * never become an admission exception just because it has no renderable IDs. */
export function retainedEmptyRelation(value: unknown, previous: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0 && Array.isArray(previous) && previous.length === 0
  return (value === null || value === "") && value === previous
}

/** Read the declared shape, without coercing a legacy scalar into a list. */
export function relationValueIds(field: { relationCardinality?: RelationCardinality }, value: unknown): string[] {
  if (field.relationCardinality !== "many") return typeof value === "string" && value.trim() ? [canonicalRecordId(value)] : []
  return Array.isArray(value) && value.length <= MAX_RELATION_IDS
    ? [...new Set(value.filter((id): id is string => typeof id === "string" && !!id.trim()).map(canonicalRecordId))] : []
}

export function recordSelectedRelationIds(fields: Array<RelationFieldTarget & { name: string }>, values: Record<string, unknown>) {
  const grouped = new Map<string, Set<string>>()
  for (const field of fields) {
    if (field.type !== "relation") continue
    const key = relationFieldTargetKey(field)
    const ids = grouped.get(key) ?? new Set<string>()
    for (const id of relationValueIds(field, values[field.name])) ids.add(id)
    grouped.set(key, ids)
  }
  return Object.fromEntries([...grouped].map(([key, ids]) => [key, [...ids]])) as Record<string, string[]>
}