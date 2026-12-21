'use server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { contract,date,payFrequency,payment,review,revision,runHistory,runHistoryFilter,scheduleKey,scope,setup,uuid } from '@/lib/payroll/contracts'
async function call(context:unknown,name:string,args:Record<string,unknown>) {
  const {site,actor}=scope.parse(context),db=await createClient(true),auth=await db.auth.getUser()
  if(auth.error || auth.data.user?.id!==actor || auth.data.user?.is_anonymous) throw new Error('Payroll unavailable')
  const {data,error}=await db.rpc(name,{p_site:site,...Object.fromEntries(Object.entries(args).map(([k,v])=>['p_'+k,v]))})
  if(error) throw new Error('Payroll operation unavailable')
  return data
}
export async function loadPayroll(context:unknown,offset:unknown) {return setup.parse(await call(context,'payroll_setup',{offset:z.number().int().min(0).max(100000).parse(offset)}))}
const historyPeriod = z.object({from:date,to:date}).strict().refine(({from,to}) => from <= to)
const scheduledPeriod = z.object({
  start: date, end: date, payDate: date, scheduleKey, frequency: payFrequency,
  employeeCount: z.number().int().positive(),
}).strict().refine(({ start, end }) => start <= end)
const periodContext = z.object({
  nextStart: date.nullable(), latestEnd: date, periods: z.array(scheduledPeriod).optional(),
}).strict().refine(({ periods, latestEnd }) => !periods || periods.every(period => period.end <= latestEnd))

export async function getPayrollPeriodContext(context: unknown) {
  return periodContext.parse(await call(context, 'payroll_period_context', {}))
}

export async function reviewPayrollPeriod(context: unknown, start: unknown, end: unknown, closeRevision: unknown = null, scheduleKey?: unknown) {
  const range = historyPeriod.parse({from:start, to:end})
  const key = review.shape.scheduleKey.parse(scheduleKey)
  const result = review.parse(await call(context, 'payroll_review_period', {
    start:range.from, end:range.to, close_revision:revision.nullable().parse(closeRevision),
    ...(key !== undefined && { schedule_key: key }),
  }))
  if (key !== undefined && result.scheduleKey !== key) throw new Error('Payroll schedule mismatch')
  return result
}
export async function listPayrollRuns(context:unknown,state:unknown,offset:unknown,period:unknown=null) {
  const range = historyPeriod.nullable().parse(period)
  return runHistory.parse(await call(context,'payroll_run_history',{
    state:runHistoryFilter.parse(state),offset:z.number().int().min(0).max(1000000).parse(offset),
    ...(range && {from:range.from,to:range.to}),
  }))
}
export async function assignContract(context:unknown,input:unknown) {return uuid.parse(await call(context,'payroll_assign',contract.parse(input)))}
export async function recordPayment(context:unknown,input:unknown) {return uuid.parse(await call(context,'payroll_remit',payment.parse(input)))}

export async function endContract(context:unknown,input:unknown){await call(context,'payroll_end_contract',z.object({contract:uuid,end:date,reason:z.string().trim().min(1).max(200)}).parse(input))}
