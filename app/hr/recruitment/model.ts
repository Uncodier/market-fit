import { z } from 'zod'
import { currencies, date, rateUnit } from '@/lib/payroll/contracts'
import { uuid } from '../people-contract'

export const tabs = ['Overview','Jobs','Applications','Candidates','Interviews','Offers','Analytics'] as const
export const stages = ['Applied','Screening','Interview','Offer','Hired','Rejected','Declined','Withdrawn'] as const
export const filters = z.object({ section: z.enum(tabs), search: z.string().trim().max(100), page: z.number().int().min(1).max(100000),
  opening:uuid.optional(), sort:z.enum(['newest','oldest','name_asc','name_desc']).optional(),
  stage:z.enum([...stages,'Talent','']).optional(), job:z.union([uuid,z.literal('')]).optional() }).strict()
export type Filters = z.infer<typeof filters>
export const slugPattern = '[a-z0-9][a-z0-9\\-]{1,62}'
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/)
const text = (max = 120) => z.string().trim().min(1).max(max)
export const pendingFilters = z.object({pending:z.enum(['hire','contract']),opening:slug.optional(),
  search:filters.shape.search,page:filters.shape.page}).strict()
export type PendingFilters = z.infer<typeof pendingFilters>
export const pendingPage = z.object({total:z.number().int().nonnegative(),rows:z.array(z.object({
  id:uuid,version:z.number().int().positive(),name:text(),title:text(),slug,starts:date,
})).max(25)})
const retention=z.number().int().min(30).max(1095)
const portal = z.object({ slug, name: text(), about: text(2000), notice: text(2000), published: z.boolean(), talent: z.boolean(), retention:retention.default(365) })
const opening = z.object({ title: text(), department: text(), description: text(4000), location: text(), branch: text(),
  capacity: z.number().int().min(1).max(500), slug: slug.refine(v => !['apply','talent','privacy'].includes(v)) })
const terms = z.object({ starts: date, expires: date, currency: z.enum(currencies), unit: rateUnit, rate: z.number().positive().max(10000000) })
const person = { name: text(), email: z.string().trim().email().max(254) }
const base = { id: uuid, version: z.number().int().positive() }
// A legacy or directly submitted email must not make a whole page unreadable.
const application = z.object({ ...base, name:z.string(), email:z.string().max(254), job: uuid.nullable(), candidate: uuid, consent: z.boolean(),
  closed_reason:z.string().nullable().default(null), erased:z.boolean().optional(), due:z.boolean().optional(),
  stage: z.enum([...stages,'Talent']), created: z.string(), employee: uuid.nullable(), contract: text().nullable(),
  interviews: z.array(z.object({ id: uuid, starts: z.string(), ends:z.string(), cancelled:z.boolean(), interviewer:uuid, rating: z.number().nullable() })),
  offer: terms.extend({ id: uuid, state: z.enum(['Draft','Approved','Sent','Accepted','Declined','Withdrawn','Cancelled','Expired']) }).nullable() })
export const delegatedRoles=['recruiter','manager','approver','interviewer'] as const
const accessRole=z.enum(delegatedRoles)
export const member=z.object({id:uuid,name:z.string(),role:accessRole.nullable(),jobs:uuid.array(),until:date.nullable()})
const metrics=z.object({applications:z.number(),hires:z.number(),avgDays:z.number().nullable(),accepted:z.number(),sent:z.number(),feedback:z.number(),scheduled:z.number()})
export const workspace = z.object({ today: date, total: z.number().int().nonnegative(), counts: z.record(z.string(),z.number()),
  role:z.enum(['owner',...delegatedRoles]), metrics, actor:uuid.optional(),
  portal: portal.extend({revision:uuid}).nullable(), rows: application.array().max(25),
  jobs: opening.extend({id:uuid,revision:uuid,created:z.string().optional(),branchName:z.string().optional(),filled:z.number(),active:z.boolean(),state:z.enum(['Draft','Open','Paused','Closed','Filled','Internal'])}).array().max(150) })
export const review = z.object({ resume: z.string().max(6000), feedback: z.string().array(), history: z.string().array(),
  submissions:z.array(z.object({id:uuid,title:z.string(),stage:z.string()})).optional(),
  versions:z.array(terms.extend({state:z.string()})).optional() })
export type Workspace = z.infer<typeof workspace>
export const candidateWorkspace=workspace.extend({
  role:z.enum(['owner','recruiter']), rows:application.array().length(1),
  submissions:application.pick({id:true,job:true,stage:true,created:true}).array().min(1),
})
export type CandidateWorkspace=z.infer<typeof candidateWorkspace>
export type Application = z.infer<typeof application>
export type Opening = Workspace['jobs'][number]

const intake = { action:z.literal('apply'), job:uuid, request:uuid, resume:text(6000) }
const slot={starts:z.string().datetime(),minutes:z.number().int().min(15).max(240).optional(),interviewer:uuid.optional()}
export const change = z.union([
  z.object({action:z.literal('grant'),member:uuid,role:accessRole,jobs:uuid.array().min(1).max(150),until:date}).strict(),
  z.object({action:z.literal('revoke'),member:uuid}).strict(),
  z.object({action:z.literal('purge'),confirmed:z.literal(true)}).strict(),
  z.object({action:z.enum(['forget','unsubscribe']),id:uuid,confirmed:z.literal(true)}).strict(),
  portal.extend({action:z.literal('portal'),revision:uuid.optional()}).strict(),
  opening.extend({action:z.literal('job'),branch:uuid,internal:z.boolean()}).strict(),
  opening.extend({action:z.literal('edit'),id:uuid,revision:uuid,branch:uuid}).strict(),
  z.object({action:z.literal('publish'),id:uuid,revision:uuid,state:z.enum(['Open','Paused','Closed'])}).strict(),
  z.object({...intake,...person}).strict(), z.object({...intake,candidate:uuid}).strict(),
  z.object({...base,action:z.literal('stage'),stage:z.literal('Screening')}).strict(),
  z.object({...base,action:z.literal('stage'),stage:z.enum(['Rejected','Withdrawn']),reason:text(300)}).strict(),
  z.object({...base,action:z.literal('interview'),...slot}).strict(),
  z.object({...base,action:z.literal('reschedule'),interview:uuid,...slot}).strict(),
  z.object({...base,action:z.literal('cancel_interview'),interview:uuid}).strict(),
  z.object({...base,action:z.literal('evaluate'),interview:uuid,rating:z.number().int().min(1).max(5),evidence:text(2000)}).strict(),
  terms.extend({...base,action:z.literal('offer'),draft:z.boolean().optional()}).strict(),
  z.object({...base,action:z.enum(['approve','send']),offer:uuid}).strict(),
  z.object({...base,action:z.literal('resolve'),reason:text(300),offer:uuid,outcome:z.enum(['Rejected','Withdrawn'])}).strict(),
  z.object({...base,action:z.literal('respond'),offer:uuid,state:z.enum(['Accepted','Declined','Withdrawn'])}).strict(),
  z.object({...base,action:z.literal('hire'),offer:uuid,confirmed:z.literal(true),mode:z.literal('new'),manager:uuid.optional(),verifiedEmail:person.email}).strict(),
  z.object({...base,action:z.literal('hire'),offer:uuid,confirmed:z.literal(true),mode:z.literal('existing'),employee:uuid}).strict(),
  z.object({...base,action:z.literal('contract'),contract:uuid}).strict(),
])
export type Change = z.infer<typeof change>
export type Save = (change: Change) => Promise<void>