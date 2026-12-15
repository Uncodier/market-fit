'use server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { calendar,contract,date,payment,review,revision,runHistory,runHistoryFilter,scope,setup,uuid } from '@/lib/payroll/contracts'
async function call(context:unknown,name:string,args:Record<string,unknown>) {
  const {site,actor}=scope.parse(context),db=await createClient(true),auth=await db.auth.getUser()
  if(auth.error || auth.data.user?.id!==actor || auth.data.user?.is_anonymous) throw new Error('Payroll unavailable')
  const {data,error}=await db.rpc(name,{p_site:site,...Object.fromEntries(Object.entries(args).map(([k,v])=>['p_'+k,v]))})
  if(error) throw new Error('Payroll operation unavailable')
  return data
}
export async function loadPayroll(context:unknown,offset:unknown) {return setup.parse(await call(context,'payroll_setup',{offset:z.number().int().min(0).max(100000).parse(offset)}))}
const historyPeriod = z.object({from:date,to:date}).strict().refine(({from,to}) => from <= to)
const periodContext = z.object({nextStart:date.nullable(), latestEnd:date}).strict()

export async function getPayrollPeriodContext(context: unknown) {
  return periodContext.parse(await call(context, 'payroll_period_context', {}))
}

export async function reviewPayrollPeriod(context: unknown, start: unknown, end: unknown, closeRevision: unknown = null) {
  const range = historyPeriod.parse({from:start, to:end})
  return review.parse(await call(context, 'payroll_review_period', {
    start:range.from, end:range.to, close_revision:revision.nullable().parse(closeRevision),
  }))
}
export async function listPayrollRuns(context:unknown,state:unknown,offset:unknown,period:unknown=null) {
  const range = historyPeriod.nullable().parse(period)
  return runHistory.parse(await call(context,'payroll_run_history',{
    state:runHistoryFilter.parse(state),offset:z.number().int().min(0).max(1000000).parse(offset),
    ...(range && {from:range.from,to:range.to}),
  }))
}
export async function saveCalendar(context:unknown,input:unknown) {await call(context,'payroll_calendar',calendar.parse(input))}
export async function assignContract(context:unknown,input:unknown) {return uuid.parse(await call(context,'payroll_assign',contract.parse(input)))}
export async function reviewPayroll(context:unknown,start:unknown,closeRevision:unknown=null) {return review.parse(await call(context,'payroll_review',{start:date.parse(start),close_revision:revision.nullable().parse(closeRevision)}))}
export async function recordPayment(context:unknown,input:unknown) {return uuid.parse(await call(context,'payroll_remit',payment.parse(input)))}

export async function endContract(context:unknown,input:unknown){await call(context,'payroll_end_contract',z.object({contract:uuid,end:date,reason:z.string().trim().min(1).max(200)}).parse(input))}
