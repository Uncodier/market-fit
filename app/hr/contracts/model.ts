import { z } from 'zod'
import { contractFields, contractSchedule, contractTerms, currencies, date, uuid, validSchedule, type ContractSchedule } from '@/lib/payroll/contracts'

export const contractsHref = '/hr/contracts'
export const contractPageSize = 50
export const maxContractPage = 1 + 1000000 / contractPageSize
export const openEnd = '9999-12-31'
export const contractStatus = z.enum(['active', 'upcoming', 'expired'])
export const contractsQuery = z.object({
  search: z.string().trim().max(100), status: z.enum(['all', ...contractStatus.options]),
  page: z.number().int().min(1).max(maxContractPage),
}).strict()

const fields = contractFields.shape
const row = contractSchedule.extend({
  id: uuid, employee_id: uuid, employee: z.string(), contract_type: z.string(), starts: date, ends: date,
  rate: fields.rate, status: contractStatus,
})
export const contractDetail = row.extend({
  multiplier: fields.multiplier, daily: fields.daily, weekly: fields.weekly,
  daily_cap: fields.daily_cap, weekly_cap: fields.weekly_cap,
  withholding_pct: fields.withholding, contribution_pct: fields.contribution,
  reason: fields.reason, last_employment_day: date.nullable(), revisable: z.boolean(),
}).refine(validSchedule)
const register = z.object({ count: z.number().int().nonnegative(), currency: z.enum(currencies).nullable() })
export const contractList = register.extend({ rows: row.refine(validSchedule).array().max(contractPageSize) })
export const contractRead = register.extend({ rows: contractDetail.array().max(1) })
export const terms = contractTerms
export type ContractRow = z.infer<typeof row>
export type ContractDetail = z.infer<typeof contractDetail>
export type ContractStatusFilter = z.infer<typeof contractsQuery>['status']

export function attendanceLabel(schedule: ContractSchedule) {
  if (schedule.basis === 'hourly') return 'attendanceRequired'
  return schedule.attendance_required ? 'attendanceTracked' : 'attendanceOff'
}

export function nextContractDay(day: string) {
  const next = new Date(`${day}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  return next.toISOString().slice(0, 10)
}