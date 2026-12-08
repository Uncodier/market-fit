import { z } from 'zod'
import { contract, currencies, date, uuid } from '@/lib/payroll/contracts'

export const contractsHref = '/hr/contracts'
export const contractPageSize = 50
export const maxContractPage = 1 + 1000000 / contractPageSize
export const openEnd = '9999-12-31'
export const contractStatus = z.enum(['active', 'upcoming', 'expired'])
export const contractsQuery = z.object({
  search: z.string().trim().max(100), status: z.enum(['all', ...contractStatus.options]),
  page: z.number().int().min(1).max(maxContractPage),
}).strict()

const row = z.object({
  id: uuid, employee_id: uuid, employee: z.string(), contract_type: z.string(), starts: date, ends: date,
  basis: contract.shape.basis, rate: contract.shape.rate, status: contractStatus,
})
export const contractDetail = row.extend({
  multiplier: contract.shape.multiplier, daily: contract.shape.daily, weekly: contract.shape.weekly,
  daily_cap: contract.shape.daily_cap, weekly_cap: contract.shape.weekly_cap,
  withholding_pct: contract.shape.withholding, contribution_pct: contract.shape.contribution,
  reason: contract.shape.reason, last_employment_day: date.nullable(), revisable: z.boolean(),
})
const register = z.object({ count: z.number().int().nonnegative(), currency: z.enum(currencies).nullable() })
export const contractList = register.extend({ rows: row.array().max(contractPageSize) })
export const contractRead = register.extend({ rows: contractDetail.array().max(1) })
export const terms = contract.omit({ employee: true }).strict().refine(({ starts, ends }) => !ends || starts <= ends)
export type ContractRow = z.infer<typeof row>
export type ContractDetail = z.infer<typeof contractDetail>
export type ContractStatusFilter = z.infer<typeof contractsQuery>['status']

export function nextContractDay(day: string) {
  const next = new Date(`${day}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  return next.toISOString().slice(0, 10)
}