import type { RelationFieldTarget } from "./relation-target"
import { canonicalRecordId } from "./record-uuid"
import { relationValueIds } from "./relation-values"

export type EntityPreviewRequest = { target: string; ids: string[]; targetCategoryId?: string }

export type RelationField = RelationFieldTarget & { name: string }

export function relationEntries<F extends RelationField>(fields: F[], relations: Record<string, unknown> | null | undefined) {
  return fields.flatMap(field => field.type === "relation"
    ? relationValueIds(field, relations?.[field.name]).map(id => ({ field, id })) : [])
}

export function entityPreviewKey(request: { target: string; targetCategoryId?: string }, id: string): string {
  return `${request.target}${request.targetCategoryId ? `:${canonicalRecordId(request.targetCategoryId)}` : ""}:${canonicalRecordId(id)}`
}

export function fieldPreviewKey(field: RelationField | undefined, id: string): string {
  if (!field) return ""
  return entityPreviewKey({ target: field.relationTarget || "lead", targetCategoryId: field.targetCategoryId }, id)
}

export function buildPreviewRequests(fields: RelationField[], relations: Record<string, unknown> | null | undefined): EntityPreviewRequest[] {
  if (!relations) return []
  return fields.flatMap(field => {
    if (field.type !== "relation") return []
    const ids = relationValueIds(field, relations[field.name])
    return ids.length ? [{ target: field.relationTarget || "lead", ids,
      ...(field.targetCategoryId ? { targetCategoryId: field.targetCategoryId } : {}),
    }] : []
  })
}

export function mergePreviewRequests(requests: EntityPreviewRequest[]): EntityPreviewRequest[] {
  const grouped = new Map<string, { request: EntityPreviewRequest; ids: Set<string> }>()
  for (const request of requests) {
    const ids = request.ids.filter(id => id.trim()).map(canonicalRecordId)
    if (!ids.length) continue
    const key = entityPreviewKey(request, "")
    const group = grouped.get(key) ?? { request, ids: new Set<string>() }
    for (const id of ids) group.ids.add(id)
    grouped.set(key, group)
  }
  return Array.from(grouped.values(), ({ request, ids }) => ({ ...request, ids: [...ids] }))
}

// Batch at the caller, not inside the public action: each server call still
// validates its own 200 IDs/request, 50 requests and 1000 total IDs bounds.
export async function fetchPreviewBatches<T>(
  requests: EntityPreviewRequest[],
  siteId: string,
  resolveBatch: (batch: EntityPreviewRequest[], siteId: string) => Promise<Record<string, T>>,
): Promise<Record<string, T>> {
  const batches: EntityPreviewRequest[][] = []
  let batch: EntityPreviewRequest[] = []
  let count = 0
  const scopes = new Map<string, Set<string>>()
  for (const request of mergePreviewRequests(requests)) {
    for (const id of request.ids) {
      const keys = scopes.get(id) || new Set<string>()
      keys.add(entityPreviewKey(request, id))
      scopes.set(id, keys)
    }
    for (let offset = 0; offset < request.ids.length;) {
      if (batch.length === 50 || count === 1000) {
        batches.push(batch)
        batch = []
        count = 0
      }
      const ids = request.ids.slice(offset, offset + Math.min(200, 1000 - count))
      batch.push({ ...request, ids })
      count += ids.length
      offset += ids.length
    }
  }
  if (batch.length) batches.push(batch)
  const result: Record<string, T> = {}
  // Sequential requests avoid an unbounded fan-out for large graphs.
  for (const next of batches) Object.assign(result, await resolveBatch(next, siteId))
  // A raw ID may look unambiguous within a batch but collide across batches.
  for (const [id, keys] of scopes) if (keys.size > 1) delete result[id]
  return result
}