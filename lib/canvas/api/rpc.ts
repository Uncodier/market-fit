import 'server-only'
import { z } from 'zod'
import {
  digestSchema, historyItemSchema, listItemSchema, receiptSchema, snapshotSchema,
  titleSchema, timestampSchema, uuidSchema, versionSchema, CANVAS_SOURCE_BYTES,
} from '../contracts'
import { isCanvasErrorCode } from '../contracts/errors'
import type { CanvasRpcArgs } from '../contracts/rpc'
import { dbCursor, encodeCursor } from './input'
import { fail, type VerifiedSite } from './server'

export async function canvasRpc<K extends keyof CanvasRpcArgs>(access: Pick<VerifiedSite, 'db'>, name: K, args: CanvasRpcArgs[K]): Promise<unknown> {
  const { data, error } = await access.db.rpc(name, args)
  if (error) fail(error.code === '42501' ? 'forbidden' : 'unavailable')
  if (data && typeof data === 'object' && 'error' in data) {
    const code: unknown = data.error?.code
    if (!isCanvasErrorCode(code)) fail('unavailable')
    const current = versionSchema.safeParse(data.error?.current_version)
    fail(code, code === 'version_conflict' && current.success ? current.data : undefined)
  }
  return data as unknown
}

// Explicit projections, not a proxy for arbitrary DB fields. In particular list/history
// may not expose HTML, author emails, clone provenance, object paths, or the operation journal.
const dbListItem = listItemSchema.omit({ id: true }).extend({ canvas_id: uuidSchema })
const dbList = z.object({
  items: z.array(dbListItem).max(100), next_cursor: dbCursor.nullable(),
  permissions: z.object({ insert: z.boolean(), update: z.boolean(), delete: z.boolean() }),
})
export function projectList(data: unknown) {
  const page = dbList.parse(data)
  return { items: page.items.map(({ canvas_id, ...row }) => ({ id: canvas_id, ...row })),
    next_cursor: encodeCursor(page.next_cursor), permissions: {
      create: page.permissions.insert, edit: page.permissions.update, delete: page.permissions.delete,
    } }
}
const dbSnapshot = z.object({
  canvas_id: uuidSchema, title: titleSchema, version: versionSchema, head_version: versionSchema,
  html: z.string().max(CANVAS_SOURCE_BYTES), sha256: digestSchema, bytes: z.number().int().nonnegative().max(CANVAS_SOURCE_BYTES),
  runtime_version: z.string().nullable(), archived_at: timestampSchema.nullable(),
  width: versionSchema.nullable(), height: versionSchema.nullable(), duration_ms: versionSchema.nullable(),
  permissions: z.object({ insert: z.boolean(), update: z.boolean(), delete: z.boolean() }),
})
export function projectSnapshot(data: unknown, canvasId: string, version: number | null) {
  const { canvas_id, permissions, ...snapshot } = dbSnapshot.parse(data)
  if (canvas_id !== canvasId || snapshot.version !== (version ?? snapshot.head_version) ||
    Buffer.byteLength(snapshot.html) !== snapshot.bytes) fail('unavailable')
  return snapshotSchema.parse({ ...snapshot, id: canvas_id, permissions: {
    edit: permissions.update && version === null && !snapshot.archived_at, restore: permissions.update && !snapshot.archived_at,
    create: permissions.insert, delete: permissions.delete,
  } })
}
const dbHistory = z.object({
  items: z.array(historyItemSchema.omit({ author_user_id: true }).extend({ author_id: uuidSchema.nullable() })).max(100),
  next_cursor: versionSchema.nullable(),
})
export function projectHistory(data: unknown) {
  const page = dbHistory.parse(data)
  return { items: page.items.map(({ author_id, ...row }) => ({ ...row, author_user_id: author_id })),
    next_cursor: page.next_cursor?.toString() ?? null }
}
export function savedReceipt(data: unknown) {
  const parsed = receiptSchema.safeParse(data)
  if (!parsed.success) fail('unknown_outcome')
  return parsed.data
}