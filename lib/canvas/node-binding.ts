import { z } from 'zod'
import { uuidSchema, versionSchema } from './contracts'

export const CANVAS_NODE = 'generate-canvas'
const target = z.object({ canvas_id: uuidSchema, base_version: versionSchema }).strict()
const result = z.object({ canvas_id: uuidSchema, version: versionSchema }).strict()
export type CanvasTarget = z.infer<typeof target>
export const canvasTarget = (raw: unknown) => target.safeParse(raw).data ?? null
export const canvasResult = (raw: unknown) => result.safeParse(raw).data ?? null

// Neither direct operations nor the retired gateway are browser-configurable.
const screenTools = new Set(['canvas', 'write_on_canvas', 'read_canvas', 'list_canvases', 'resolve_canvas_by_title',
  'read_screen_context', 'read_canvas_media_references', 'transcribe_canvas_video'])
export function withoutCanvasOverrides(value: unknown) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter(([name]) => !screenTools.has(name)))
}

/** Copying a graph card must not grant the copy a document write target. */
export function unbindCanvas(settings: Record<string, unknown>) {
  const next = { ...settings }
  delete next.canvas_target
  if ('tool_overrides' in next) next.tool_overrides = withoutCanvasOverrides(next.tool_overrides)
  return next
}