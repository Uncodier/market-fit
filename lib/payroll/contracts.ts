import { z } from 'zod'
import { isDateOnly } from '@/lib/finance/due-date'
import { earning } from './earnings'
export const uuid=z.string().uuid(),date=z.string().refine(isDateOnly),scope=z.object({site:uuid,actor:uuid}).strict()
export const currencies=['USD','EUR','GBP','CAD','MXN','AUD'] as const
const limit=(max:number)=>z.number().int().min(0).max(max).nullable(),pct=z.number().min(0).max(100)
export const payFrequency = z.enum(['weekly', 'biweekly', 'semimonthly', 'monthly'])
export const rateUnit = z.enum(['weekly', 'monthly', 'hourly'])
export const contractSchedule = z.object({
  basis: z.enum(['hourly', 'fixed']), rate_unit: rateUnit, frequency: payFrequency,
  pay_lag: z.number().int().min(0).max(31), attendance_required: z.boolean(),
})
export type ContractSchedule = z.infer<typeof contractSchedule>
export function validSchedule({ basis, rate_unit, attendance_required }: ContractSchedule) {
  return basis === 'hourly' ? rate_unit === 'hourly' && attendance_required : rate_unit !== 'hourly'
}
export const contractFields = contractSchedule.extend({
  type: z.string().trim().min(1).max(80), starts: date, ends: date.nullable(),
  pay_lag: contractSchedule.shape.pay_lag.default(0),
  rate: z.number().positive().max(1e7), multiplier: z.number().min(1).max(10),
  daily: limit(1500), weekly: limit(10080), daily_cap: limit(1500), weekly_cap: limit(10080),
  withholding: pct, contribution: pct, reason: z.string().trim().min(1).max(200),
}).strict()
function validTerms(input: z.infer<typeof contractFields>) {
  return validSchedule(input) && (!input.ends || input.starts <= input.ends)
}
export const contractTerms = contractFields.refine(validTerms)
export const contract = contractFields.extend({ employee: uuid }).refine(validTerms)
const money=z.number().finite(), totals=z.object({gross:money,net:money,withholding:money,contribution:money})
const line=z.object({ordinaryMinutes:z.number(),extraMinutes:z.number(),gross:money,withholding:money,contribution:money,contract:z.object({id:uuid,contract_type:z.string(),basis:z.enum(['hourly','fixed']),rate_unit:rateUnit.optional(),frequency:payFrequency.optional(),rate:money,multiplier:money,withholding_pct:money,contribution_pct:money,starts:date,ends:date}),segments:z.array(z.object({flagged:z.number(),overDailyCap:z.number(),overWeeklyCap:z.number(),evidence:z.object({interval_id:uuid,approval_id:uuid,day:date,branch:uuid})}))})
const earningLine=line.extend({earnings:z.array(earning).optional()})
export const employee=totals.extend({employee:uuid,name:z.string(),issues:z.array(z.string()),lines:z.array(earningLine)})
const header=z.object({employer:z.string(),currency:z.enum(currencies),periodStart:date,periodEnd:date,payDate:date})
export const slip=z.object({id:uuid,statement:header.merge(employee).extend({lines:z.array(earningLine.omit({segments:true}))})})
export const payment=z.object({run:uuid,employee:uuid,kind:z.enum(['wages','withholding','contribution']),amount:z.number().positive(),paid:date,reference:z.string().trim().min(1).max(120)})
export const revision=z.string().regex(/^[a-f0-9]{64}$/)
export const runHistoryFilter=z.enum(['all','draft','closed'])
export const scheduleKey = z.string().regex(/^[a-f0-9]{64}$/i)
// Older RPCs omit this field. An explicit empty key identifies a pre-schedule run.
const savedScheduleKey = scheduleKey.or(z.literal('')).optional()
const runHistoryRow=totals.extend({period:date,periodEnd:date,payDate:date,currency:z.enum(currencies),
  scheduleKey:savedScheduleKey,frequency:payFrequency.nullable().optional(),
  employeeCount:z.number().int().nonnegative(),state:runHistoryFilter.exclude(['all'])}).strict()
export const runHistory=z.array(runHistoryRow).max(26)
export type RunHistoryRow=z.infer<typeof runHistoryRow>
export const review=z.object({run:uuid,state:z.enum(['draft','closed']),revision,scheduleKey:savedScheduleKey,
  snapshot:header.merge(totals).extend({frequency:payFrequency.optional(),blocked:z.boolean(),employees:z.array(employee)}),
  remittances:z.array(z.object({id:uuid,employee_id:uuid,kind:payment.shape.kind,amount:money,paid_on:date,reference:z.string()}))})
export const setup=z.object({
  automaticDrafts:z.boolean().optional(),
  calendar:z.object({employer:z.string(),currency:z.string(),zone:z.string(),week_start:z.number().int().min(1).max(7),pay_lag:contractSchedule.shape.pay_lag}).nullable(),
  employees:z.array(z.object({id:uuid,name:z.string(),assignments:z.array(z.object({id:uuid,contract_type:z.string(),starts:date,ends:date,basis:z.string(),rate:money,rate_unit:rateUnit.optional()}))})),
})
