import { z } from 'zod'
import { isDateOnly } from '@/lib/finance/due-date'
import { earning } from './earnings'
export const uuid=z.string().uuid(),date=z.string().refine(isDateOnly),scope=z.object({site:uuid,actor:uuid}).strict()
export const currencies=['USD','EUR','GBP','CAD','MXN','AUD'] as const
export const calendar=z.object({employer:z.string().trim().min(1).max(120),currency:z.enum(currencies),zone:z.string().min(1).max(100),week:z.number().int().min(1).max(7),lag:z.number().int().min(0).max(31)})
const limit=(max:number)=>z.number().int().min(0).max(max).nullable(),pct=z.number().min(0).max(100)
export const contract=z.object({employee:uuid,type:z.string().trim().min(1).max(80),starts:date,ends:date.nullable(),basis:z.enum(['hourly','fixed']),rate:z.number().positive().max(1e7),multiplier:z.number().min(1).max(10),daily:limit(1500),weekly:limit(10080),daily_cap:limit(1500),weekly_cap:limit(10080),withholding:pct,contribution:pct,reason:z.string().trim().min(1).max(200)})
const money=z.number().finite(), totals=z.object({gross:money,net:money,withholding:money,contribution:money})
const line=z.object({ordinaryMinutes:z.number(),extraMinutes:z.number(),gross:money,withholding:money,contribution:money,contract:z.object({id:uuid,contract_type:z.string(),basis:z.enum(['hourly','fixed']),rate:money,multiplier:money,withholding_pct:money,contribution_pct:money,starts:date,ends:date}),segments:z.array(z.object({flagged:z.number(),overDailyCap:z.number(),overWeeklyCap:z.number(),evidence:z.object({interval_id:uuid,approval_id:uuid,day:date,branch:uuid})}))})
const earningLine=line.extend({earnings:z.array(earning).optional()})
export const employee=totals.extend({employee:uuid,name:z.string(),issues:z.array(z.string()),lines:z.array(earningLine)})
const header=z.object({employer:z.string(),currency:z.enum(currencies),periodStart:date,periodEnd:date,payDate:date})
export const slip=z.object({id:uuid,statement:header.merge(employee).extend({lines:z.array(earningLine.omit({segments:true}))})})
export const payment=z.object({run:uuid,employee:uuid,kind:z.enum(['wages','withholding','contribution']),amount:z.number().positive(),paid:date,reference:z.string().trim().min(1).max(120)})
export const revision=z.string().regex(/^[a-f0-9]{64}$/)
export const runHistoryFilter=z.enum(['all','draft','closed'])
const runHistoryRow=totals.extend({period:date,periodEnd:date,payDate:date,currency:z.enum(currencies),
  employeeCount:z.number().int().nonnegative(),state:runHistoryFilter.exclude(['all'])}).strict()
export const runHistory=z.array(runHistoryRow).max(26)
export type RunHistoryRow=z.infer<typeof runHistoryRow>
export const review=z.object({run:uuid,state:z.enum(['draft','closed']),revision,snapshot:header.merge(totals).extend({blocked:z.boolean(),employees:z.array(employee)}),remittances:z.array(z.object({id:uuid,employee_id:uuid,kind:payment.shape.kind,amount:money,paid_on:date,reference:z.string()}))})
export const setup=z.object({calendar:z.object({employer:z.string(),currency:z.string(),zone:z.string(),week_start:z.number(),pay_lag:z.number()}).nullable(),employees:z.array(z.object({id:uuid,name:z.string(),assignments:z.array(z.object({id:uuid,contract_type:z.string(),starts:date,ends:date,basis:z.string(),rate:money}))}))})
