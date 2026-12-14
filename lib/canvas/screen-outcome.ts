import { z } from 'zod'
import { uuidSchema, versionSchema } from './contracts'
import type { ScreenContextHint } from './screen-context'

/** These IDs are comparison hints, never authority. In particular, a status lookup
 * sends no original prompt, selection, read-only grant or mutation instructions. */
export const screenRefSchema = z.object({ site_id: uuidSchema, request_id: uuidSchema,
  instance_id: uuidSchema.optional(), instance_node_id: uuidSchema.optional() })
export type ScreenRef = z.infer<typeof screenRefSchema>

export const screenProofSchema = z.object({ screen_key: z.enum(['canvases', 'contentCreator', 'assets']),
  resource: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('canvas'), id: uuidSchema, version: versionSchema }).strict(),
    z.object({ kind: z.literal('asset'), id: uuidSchema }).strict(),
    z.object({ kind: z.literal('collection'), id: uuidSchema }).strict(),
  ]) }).refine(p => p.screen_key === 'assets' ? p.resource.kind === 'asset'
    : p.resource.kind === 'canvas' || (p.screen_key === 'canvases' && p.resource.kind === 'collection'))
export type ScreenProof = z.infer<typeof screenProofSchema>

export function expectedProof(site: string, hint?: ScreenContextHint): ScreenProof {
  return hint ? { screen_key: hint.screen_key, resource: hint.resource }
    : { screen_key: 'canvases', resource: { kind: 'collection', id: site } }
}
export function sameProof(a: ScreenProof, b: ScreenProof) {
  return a.screen_key === b.screen_key && a.resource.kind === b.resource.kind && a.resource.id === b.resource.id &&
    (a.resource.kind !== 'canvas' || (b.resource.kind === 'canvas' && a.resource.version === b.resource.version))
}