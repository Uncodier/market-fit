import { z } from 'zod'
import { paperSize, type PaperSize } from '../paper'
import { layoutSchema, type Layout } from '../signing/signature-layout'

export const kind = z.enum(['template', 'clause'])
export type Kind = z.infer<typeof kind>
export const reference = z.object({ id:z.string().uuid(), revision:z.number().int().positive() }).strict()
export type Reference = z.infer<typeof reference>
export type Item = Reference & { title:string; kind:Kind; status:'draft'|'approved'; body:string; paper_size?:PaperSize; signing_layout?:Layout; updated_at?:string; clauses?:ClauseLink[] }
export type Listing = { rows:Omit<Item,'body'|'signing_layout'|'clauses'>[]; more:boolean }
export type Snapshot = Pick<Item,'revision'|'title'|'body'|'status'|'updated_at'|'paper_size'|'signing_layout'|'clauses'>
export type VersionSummary = Omit<Snapshot,'body'|'signing_layout'|'clauses'>
export type HistoryPage = { rows:VersionSummary[]; more:boolean }
export const pageSize = 12
export const filters = z.object({ kind, page:z.number().int().min(0).max(10000), search:z.string().max(120) }).strict()

// Free text is never proof of de-identification; also require attestation in the UI.
const sensitive = /(?:https?|file|blob):|www\.|data:[^,]{0,100};base64,|\/sign\/|\S@\S|\b(?:bearer\s+\S+|(?:otp|verification code|invitation token|access token|password)\s*[:=]?\s*\S+)|[A-Za-z0-9_+/=-]{64,}|[\u202a-\u202e\u2066-\u2069]/i
const text = (limit:number) => z.string().trim().min(1).max(limit).refine(value => !sensitive.test(value) && !value.includes('\0'))
export const clauseLink=reference.extend({title:text(120),body:text(8000),custom:text(8000).nullable(),required:z.boolean()}).strict()
export type ClauseLink=z.infer<typeof clauseLink>
const clauseLinks=z.array(clauseLink).max(50).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length)
export const change = z.discriminatedUnion('action', [
  z.object({ action:z.literal('save'), item:reference.optional(), kind, title:text(120), body:text(30000), clauses:clauseLinks.optional(), paper_size:paperSize.optional(), signing_layout:layoutSchema.optional(), anonymous:z.literal(true) }).strict(),
  z.object({ action:z.enum(['approve','withdraw','archive']), item:reference }).strict(),
])
export type Change = z.infer<typeof change>
export const operations = { draft:'Draft', rewrite:'Rewrite', translate:'Translate', review:'Review & suggest edits' }
export type Operation = keyof typeof operations
export const request = z.object({
  operation:z.enum(['draft','rewrite','translate','review']), consent:z.literal(true),
  agreement:text(100), language:text(60), jurisdiction:text(120), instruction:z.union([text(1500),z.literal('')]),
  body:z.union([text(30000),z.literal('')]), quoteId:z.string().uuid().optional(), item:reference.optional(),
}).strict().refine(input => input.operation === 'draft' ? !input.body : !!input.body || (input.operation==='rewrite' && !!input.item))
export type AuthorRequest = z.infer<typeof request>
export const approvedText = text(30000)
export const quote = z.object({
  currency:z.string().regex(/^[A-Z]{3}$/), total:z.string().regex(/^\d+(?:\.\d+)?$/),
  snapshot:z.string().regex(/^[0-9a-f]{64}$/),
  lines:z.array(z.object({ name:text(240).nullable(), recurring:z.boolean().nullable() }).strict()).min(1).max(100),
}).strict()
const notes = z.array(text(600)).max(20)
export const suggestion = z.object({
  body:z.union([text(30000),z.literal('')]), summary:text(1200), obligations:notes, inconsistencies:notes, fields:notes,
}).strict()
export type Suggestion = z.infer<typeof suggestion> & { quoteTotal?:string }

export function variables(body:string) {
  return Array.from(new Set(body.match(/\{\{[^{}\n]{1,120}\}\}/g) || []))
}