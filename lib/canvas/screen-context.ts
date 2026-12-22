import { z } from 'zod'

const objectId = z.string().min(1).max(128).refine(id => !/[\s\u0000-\u001f\u007f]/u.test(id))
const uuid = z.string().uuid().transform(id => id.toLowerCase())
const version = z.number().int().min(1).max(2147483647)
const range = z.object({ start: z.number().int().min(0), end: z.number().int().max(262144) }).strict().refine(r => r.start < r.end)
const picked = z.union([
  z.object({ kind: z.literal('layer'), id: objectId }).strict(),
  z.object({ kind: z.literal('element'), layer_id: objectId, id: objectId }).strict(),
  z.object({ kind: z.literal('element'), layer_id: objectId, source_range: range }).strict(),
  z.object({ kind: z.literal('asset'), id: uuid }).strict(),
])
const schema = z.object({
  schema_version: z.literal(1), screen_key: z.enum(['canvases', 'contentCreator', 'assets']),
  resource: z.discriminatedUnion('kind', [z.object({ kind: z.literal('canvas'), id: uuid, version }).strict(),
    z.object({ kind: z.literal('asset'), id: uuid }).strict()]),
  selection: z.array(picked).max(16),
  view: z.object({ mode: z.enum(['design', 'source', 'preview', 'library']), playhead_ms: z.number().int().min(0).max(7_200_000).optional() }).strict(),
}).strict().refine(s => s.screen_key === 'assets'
  ? s.resource.kind === 'asset' && s.view.mode === 'library' && s.view.playhead_ms === undefined && s.selection.every(x => x.kind === 'asset' && x.id === s.resource.id)
  : s.resource.kind === 'canvas' && s.view.mode !== 'library')

export type ScreenObjectRef = z.infer<typeof picked>
export type ScreenContextHint = z.infer<typeof schema>

/** Only these editor selectors may accompany a normal Robots Ask. Never forward
 * authored source, asset URLs or renderer properties as conversation context. */
const askHint = z.object({ canvas_id: uuid, version, read_only: z.boolean(), selection: z.array(picked).max(16),
  video_layer: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).optional(),
  omit_selection: z.literal(true).optional(),
  playhead_ms: z.number().int().min(0).max(7_200_000).optional() }).strict().refine(h => !h.video_layer || !h.read_only)
  .refine(h => !h.omit_selection || (!h.video_layer && !h.selection.length && h.playhead_ms === undefined))
export function validCanvasAskHint(raw: unknown) {
  const result = askHint.safeParse(raw)
  return result.success && new TextEncoder().encode(JSON.stringify(result.data)).length <= 4096
}

/** An object hint is neither model instructions nor permission to read a resource. */
export function parseScreenContextHint(raw: unknown): ScreenContextHint {
  const result = schema.safeParse(raw)
  if (!result.success) throw new Error('Invalid screen context.')
  const hint = result.data
  if (new TextEncoder().encode(JSON.stringify(hint)).length > 4096) throw new Error('Screen context is too large.')
  const seen = new Set<string>()
  hint.selection = hint.selection.filter(ref => {
    const key = JSON.stringify(ref)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return hint
}