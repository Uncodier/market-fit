import { z } from 'zod'
import { isDateOnly } from '@/lib/finance/due-date'
import { branch, instant, site, uuid, zone } from '../clock-contract'

export const date = z.string().refine(isDateOnly)
export const selection = branch.extend({ employeeId: uuid, day: date })
export const revision = z.string().regex(/^[a-f0-9]{64}$/)
export const period = site.extend({ from: date, through: date }).refine(v => {
  const span = Date.parse(v.through) - Date.parse(v.from)
  return span >= 0 && span <= 30 * 86400000
})
const row = z.object({ start_source_id: uuid, end_source_id: uuid.nullable(), start_correction_id: uuid.nullable(),
  end_correction_id: uuid.nullable(), start_at: instant, end_at: instant.nullable(), time_zone: zone,
  minutes: z.number().int().nonnegative().nullable(), issue: z.string().nullish() })
export const review = z.object({ approval: uuid.optional(), approvedAt: instant.optional(), ready: z.boolean(),
  pending: z.boolean(), revision, rows: row.array().max(500) })
export const approved = row.extend({ id: uuid, approval_id: uuid, employee_id: uuid, location_id: uuid, work_date: date,
  approved_at: instant, approved_by: uuid, classification: z.literal('worked'), end_at: instant, end_source_id: uuid,
  minutes: z.number().int().nonnegative() })
export type Approved = z.infer<typeof approved>

export const approvalDecision = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('approved'), approvalId: uuid }),
  z.object({ outcome: z.literal('pending_adjustment'), runIds: uuid.array().nonempty() }),
])
export const adjustmentPage = site.extend({ cursor: z.object({ before: instant, id: uuid }).nullable() })
export const adjustment = z.object({
  id: uuid, recorded_at: instant, employee_id: uuid, display_name: z.string(), branch: z.string(),
  run_id: uuid, period_start: date, work_date: date.nullable(), correction_id: uuid.nullable(),
  evidence: z.union([row.array().max(500), z.object({action: z.enum(['in','out']),
    originalAt: instant.nullable(), proposedAt: instant, punchId: uuid.nullable()})]),
})
