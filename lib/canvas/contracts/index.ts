import { z } from 'zod'

export const CANVAS_SOURCE_BYTES = 256 * 1024
export const uuidSchema = z.string().uuid()
export const versionSchema = z.number().int().positive().max(2_147_483_647)
// PostgreSQL length(text) counts Unicode characters, not JavaScript UTF-16 code units.
const titleLimit = (s: string) => [...s].length <= 200
export const titleSchema = z.string().min(1).max(400).refine(titleLimit)
const inputTitle = z.string().trim().pipe(titleSchema)
export const digestSchema = z.string().regex(/^[0-9a-f]{64}$/)
export const timestampSchema = z.string().datetime({ offset: true })
const count = z.number().int().nonnegative().max(CANVAS_SOURCE_BYTES)
const html = z.string().max(CANVAS_SOURCE_BYTES)
const summaryText = z.string().max(1000).refine(s => [...s].length <= 500)
const summary = summaryText.optional()
const geometry = {
  width: versionSchema.nullable(), height: versionSchema.nullable(), duration_ms: versionSchema.nullable(),
}

export const createInputSchema = z.union([
  z.object({ title: inputTitle, html, summary }).strict(),
  z.object({
    title: inputTitle, template: z.literal('starter@1'), summary,
    width: versionSchema.max(16384).optional(), height: versionSchema.max(16384).optional(),
    duration_ms: versionSchema.max(7_200_000).optional(),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).optional(),
  }).strict(),
])
const expected = { expected_version: versionSchema, summary }
export const commandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('replace'), ...expected, html }).strict(),
  z.object({ action: z.literal('patch'), ...expected, changes: z.array(z.object({
    old_text: html.min(1), new_text: html,
  }).strict()).min(1).max(100) }).strict(),
  z.object({ action: z.literal('clone_version'), version: versionSchema, title: inputTitle, summary }).strict(),
  z.object({ action: z.literal('restore_version'), ...expected, version: versionSchema }).strict(),
  z.object({ action: z.literal('rename'), ...expected, title: inputTitle }).strict(),
  z.object({ action: z.literal('archive'), ...expected }).strict(),
  z.object({ action: z.literal('unarchive'), ...expected }).strict(),
])

export const receiptSchema = z.object({
  saved: z.literal(true), changed: z.boolean(), canvas_id: uuidSchema, version: versionSchema, editor_path: z.string(),
}).refine(r => r.editor_path === `/canvas/${r.canvas_id}?version=${r.version}`)

export const listItemSchema = z.object({
  id: uuidSchema, title: titleSchema, ...geometry, head_version: versionSchema,
  updated_at: timestampSchema, archived_at: timestampSchema.nullable(),
})
export const listSchema = z.object({
  items: z.array(listItemSchema).max(100), next_cursor: z.string().min(1).max(384).nullable(),
  permissions: z.object({ create: z.boolean(), edit: z.boolean(), delete: z.boolean() }),
})
export const snapshotSchema = z.object({
  id: uuidSchema, title: titleSchema, ...geometry, version: versionSchema, head_version: versionSchema,
  html, bytes: count, sha256: digestSchema, runtime_version: z.string().nullable(), archived_at: timestampSchema.nullable(),
  permissions: z.object({ edit: z.boolean(), restore: z.boolean(), create: z.boolean(), delete: z.boolean() }),
}).refine(s => s.version <= s.head_version)
export const historyItemSchema = z.object({
  version: versionSchema, title: titleSchema, created_at: timestampSchema, author_user_id: uuidSchema.nullable(),
  producer: z.enum(['editor', 'agent']), change_kind: z.string().min(1).max(64), summary: summaryText.nullable(),
  sha256: digestSchema, bytes: count,
})
export const historySchema = z.object({
  items: z.array(historyItemSchema).max(100), next_cursor: z.string().regex(/^[1-9]\d{0,9}$/).nullable(),
})

export type CanvasCreateInput = z.infer<typeof createInputSchema>
export type CanvasCommand = z.infer<typeof commandSchema>
export type CanvasReceipt = z.infer<typeof receiptSchema>
export type CanvasListItem = z.infer<typeof listItemSchema>
export type CanvasList = z.infer<typeof listSchema>
export type CanvasSnapshot = z.infer<typeof snapshotSchema>
export type CanvasVersion = z.infer<typeof historyItemSchema>
export type CanvasHistory = z.infer<typeof historySchema>
export type CanvasPageQuery = { limit?: number; cursor?: string }
export type CanvasListQuery = CanvasPageQuery & { query?: string; status?: 'active' | 'archived' }

/** A successful-looking payload is not evidence for this particular mutation unless
 * the target and version transition agree with the original command. */
export function matchesCommand(receipt: CanvasReceipt, command: CanvasCommand | { action: 'create' }, target?: string) {
  if (command.action === 'create' || command.action === 'clone_version') {
    return receipt.version === 1 && receipt.changed && receipt.canvas_id !== target
  }
  return receipt.canvas_id === target && receipt.version === command.expected_version + (receipt.changed ? 1 : 0) &&
    (command.action !== 'restore_version' || receipt.changed)
}