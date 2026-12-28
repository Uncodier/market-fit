import { z } from 'zod'
import { paperSize } from './paper'
import type { Directory } from './signing/schema'
import { layoutSchema, type Layout } from './signing/signature-layout'
import type { SubscriptionInvoice } from '@/app/subscriptions/actions'

const id = z.string().uuid()
export const scopeSchema = z.object({ site: id, actor: id, demo: z.literal(false).optional() }).strict()
export type Scope = z.infer<typeof scopeSchema>
export type Source = { site: string; demo: true } | (Scope & { demo: false })
export const queues = { all: 'All', draft: 'Drafts', review: 'In review', waiting: 'Waiting for others', signed: 'Completed', expired:'Expired', closed:'Stopped' }
export type Queue = keyof typeof queues
export const pageSize = 25
export const filtersSchema = z.object({
  q: z.string().max(120), status: z.enum(['all','draft','review','waiting','signed','expired','closed']),
  page: z.number().int().min(1).max(10000), sort: z.enum(['newest','oldest','updated_at']),
}).strict()
export type Filters = z.infer<typeof filtersSchema>
export function reviewIssues({body,recipients,signing_layout}: {body:string;recipients:string[];signing_layout?:Layout}) {
  const issues:string[]=[]
  if (!body.trim()) issues.push('Add the agreement text.')
  if (body.includes('{{')) issues.push('Resolve all template variables.')
  if (!recipients.length) issues.push('Add at least one recipient.')
  if (recipients.length>12 || recipients.some(name=>!name.trim() || name.trim().length>120)) issues.push('Use up to 12 recipient names, each up to 120 characters.')
  if (signing_layout?.length && signing_layout.length!==recipients.length) issues.push('Match the number of recipients to the template roles or reset the signing fields.')
  return issues
}
export const draftSchema = z.object({
  signing_layout:layoutSchema.optional(),
  paper_size: paperSize.optional(),
  id: id.nullable(), revision: z.number().int().min(0), title: z.string().trim().min(1).max(160),
  body: z.string().max(30000), recipients: z.array(z.string().trim().min(1).max(120)).max(12),
  renewal: z.string().date().nullable(), status: z.enum(['draft','review']), lead_id: id,
  quotation_id: id.nullable(), subscription_id: id.nullable(), deal_id: id.nullable(),
}).strict().refine(row => !(row.quotation_id && row.subscription_id) && (row.id ? row.revision > 0 : row.revision === 0 && row.status === 'draft') &&
  (row.status !== 'review' || !reviewIssues(row).length))
export type Draft = z.infer<typeof draftSchema>
export type Line = { id: string; name: string | null; quantity: number; price: number; recurring: boolean | null }
export type Terms = { currency: string; amount: number; lines?: Line[]; name?: string; discount?: number; tax?: number }
export type ContractRow = Omit<Draft, 'id' | 'status' | 'body' | 'recipients'> & {
  progress?: {state:string;signed:number;required:number;activation:string;expires:string;final:boolean} | null
  id: string; status: Exclude<Queue,'all'>; updated_at: string; created_at: string; customer: string; terms: Terms | null
}
export type Version = { revision: number; created_at: string; status: string }
export type ContractDetail = ContractRow & {
  sampleLead?:{id:string;name:string;email:string|null;phone:string|null;status:string|null}
  sampleEmployee?:Directory['employees'][number]
  predecessor?:string|null;relation?:string|null
  body: string; recipients: string[]; versions: Version[]; invoices?: SubscriptionInvoice[]; signedCount?: number
}
export type ContractList = { rows: ContractRow[]; count: number }
export type Result<T> = { data: T; error?: never } | { error: string; data?: never }
export const statusLabels = { draft: 'Draft', review: 'In review', waiting: 'Waiting for others', signed: 'Signed',expired:'Expired',closed:'Stopped' }
export function displayStatus(row:ContractRow) {
  if (row.status==='closed') return row.progress?.state || 'Stopped'
  if (row.status==='waiting' && (row.progress?.signed || ('signedCount' in row && row.signedCount))) return 'Partially signed'
  return statusLabels[row.status]
}
export const templates = {
  blank: '',
  nda: 'Confidentiality agreement\n\nParties: {{parties}}\nPurpose: {{purpose}}\n\nEach party will use confidential information only for the stated purpose.\n\nExceptions and permitted disclosures: {{exceptions}}\nDuration: {{duration}}\nGoverning law: {{jurisdiction}}',
  service: 'Services agreement\n\nParties: {{parties}}\nScope and deliverables: {{scope}}\nStart and end dates: {{term}}\nPayment terms: {{terms}}\nTermination: {{termination}}\nGoverning law: {{jurisdiction}}',
}
export function amount(terms: Terms | null) {
  return terms ? new Intl.NumberFormat('en', { style: 'currency', currency: terms.currency }).format(terms.amount) : 'Signature only'
}
export const unavailable = 'Contracts are unavailable. Check your access and try again.'
export const denied = 'This workspace requires unrestricted commercial administrator access.'