import { z } from 'zod'

export const uuid = z.string().uuid()
export const scope = z.object({ site: uuid, employee: uuid, actor: uuid }).strict()
export type Scope = z.infer<typeof scope>
export const fieldKind = z.enum(['text', 'number', 'date', 'boolean'])
export const documentKind = z.enum(['contract', 'certificate', 'other'])
export const maxPdfBytes = 512 * 1024
export const label = z.string().trim().min(1).max(80)
export const scalar = z.union([z.string().max(2000), z.boolean(), z.number().finite().safe(), z.null()])
export const dossier = z.object({
  name: z.string(), capabilities: z.array(z.string()),
  fields: z.array(z.object({ id: uuid, label, purpose: z.string(), kind: fieldKind, value: z.union([z.string(), z.number(), z.boolean(), z.null()]) })),
  documents: z.array(z.object({ id: uuid, label, kind: documentKind, from: z.string().nullable(), until: z.string().nullable() })),
  events: z.array(z.object({ id: z.number(), event: z.string(), actor_id: uuid, target_id: uuid.nullable(), happened_at: z.string() })),
})
export type Dossier = z.infer<typeof dossier>
