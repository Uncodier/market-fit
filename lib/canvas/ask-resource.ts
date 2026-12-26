import { z } from 'zod'
import { validCanvasAskHint } from '@/lib/canvas/screen-context'
import type { CanvasHint } from '@/app/robots/canvas-chat-context'

export function resourceContext({ canvas_id: id, version, read_only, selection, ...metadata }: CanvasHint) {
  return { type: 'canvas' as const, id, version, read_only, selection, metadata }
}

const selector = z.object({
  type: z.literal('canvas'), id: z.string().uuid(), version: z.number().int().positive(),
  read_only: z.boolean(), selection: z.array(z.unknown()).max(16),
  metadata: z.object({ playhead_ms: z.number().optional(), video_layer: z.string().optional(), omit_selection: z.literal(true).optional() }).strict().optional(),
}).strict()

export function validCanvasContext(value:unknown) {
  const parsed = selector.safeParse(value)
  if (!parsed.success) return false
  const { id, version, read_only, selection, metadata } = parsed.data
  return validCanvasAskHint({ canvas_id: id, version, read_only, selection, ...metadata })
}
