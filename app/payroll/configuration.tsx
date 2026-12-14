'use client'
import { usePayrollText } from './workspace'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { AssignmentTable } from './settings/assignment-table'
import { StatementRows } from './settings/statement-rows'
import { FormSection } from './settings/form-section'
import { ContractSource } from './settings/contract-source'
import { useState } from 'react'
import type { z } from 'zod'
import { currencies,type setup } from '@/lib/payroll/contracts'
import type { PayrollContext } from './access'
import { PayrollActionDialog } from './action-dialog'
import { Input } from '@/app/components/ui/input'
import { assignContract,saveCalendar,endContract } from './actions'
import { assignContractTemplate } from './template-access'
export type Context=PayrollContext
export function Field({name,label,type='text',optional=false,step,max,min}:{name:string;label:string;type?:string;optional?:boolean;step?:string;max?:number;min?:number}) {
  return <label className="grid content-start gap-1 text-sm font-medium">{label}<Input name={name} type={type} required={!optional} step={step} max={max} min={min}/></label>
}
export function Configuration({id,context,data,reload,employeeId}:{id?:string;context:Context;data:z.infer<typeof setup>;reload:()=>Promise<unknown>;employeeId?:string}) {
  const { p } = usePayrollText()
  const [message,say]=useState('')
  const cal=data.calendar
  async function save(f: FormData){
    if (context.demo) return
    const str = (k: string) => String(f.get(k) ?? '')
    const n = (k: string) => str(k) === '' ? null : Number(str(k))
    if (!cal) await saveCalendar(context,{employer:str('employer'),currency:str('currency'),zone:str('zone'),week:n('week'),lag:n('lag')})
    else if (employeeId && str('contractSource') === 'template') await assignContractTemplate(context, employeeId, f)
    else await assignContract(context,{employee:employeeId ?? str('employee'),starts:str('starts'),ends:str('ends')||null,type:str('type'),basis:str('basis'),rate:n('rate'),multiplier:n('multiplier'),daily:n('daily'),weekly:n('weekly'),daily_cap:n('daily_cap'),weekly_cap:n('weekly_cap'),withholding:n('withholding'),contribution:n('contribution'),reason:str('reason')})
    await reload(); say(p('saved'))
  }
  const manual = cal && <>
      <FormSection title={p('assignmentDetails')}>{!employeeId && <label>{p('employee')}<select required name="employee" className="mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm" defaultValue=""><option value="">{p('chooseEmployee')}</option>{data.employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>}
      <Field label={p('contractType')} name="type"/><label>{p('basis')}<select name="basis" className="mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="hourly">{p('hourly')}</option><option value="fixed">{p('fixed')}</option></select></label>
      <Field name="starts" label={p('starts')} type="date"/><Field name="ends" label={p('ends')} type="date" optional/></FormSection>
      <FormSection title={p('rules')}><Field name="rate" label={p('rate',{currency:cal.currency})} type="number" step="0.0001" min={0.0001}/><Field name="multiplier" label={p('multiplier')} type="number" step="0.0001" min={1} max={10}/>
      {(['daily','weekly','daily_cap','weekly_cap'] as const).map(name=><Field key={name} name={name} label={p(name)} type="number" min={0} optional/>)}
      <Field label={p('withholdingPct')} name="withholding" type="number" min={0} max={100} step="0.0001"/><Field label={p('contributionPct')} name="contribution" type="number" min={0} max={100} step="0.0001"/>
      </FormSection><Field label={p('reason')} name="reason"/></>
  const editor = (
    <PayrollActionDialog disabled={!!context.demo} wide key={cal ? 'terms' : 'calendar'} title={p(cal ? 'publishTerms' : 'createCalendar')} action={cal ? undefined : p('saveCalendar')} description={p(cal ? 'termsHint' : 'init')} failure={p('notSaved')} submit={save}>{!cal?<>
      <Field label={p('employer')} name="employer"/><label>{p('currency')}<select className="mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm" name="currency" required defaultValue=""><option value="">{p('chooseCurrency')}</option>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
      <Field label={p('zone')} name="zone"/><Field label={p('weekday')} name="week" type="number" min={1} max={7}/>
      <Field label={p('lag')} name="lag" type="number" min={0} max={31}/></> : employeeId ? <ContractSource context={context} manual={manual} assignment={<>
        <Field name="starts" label={p('starts')} type="date"/><Field name="ends" label={p('ends')} type="date" optional/>
        <Field name="rate" label={p('rate',{currency:cal.currency})} type="number" step="0.0001" min={0.0001}/>
        <Field name="reason" label={p('reason')}/>
      </>}/> : manual}
      </PayrollActionDialog>)
  return <FinanceStatementCard id={id} title={p('config')} action={editor}>
    {cal ? !employeeId && <StatementRows title={p('config')} rows={[
      {label:p('employer'), value:cal.employer}, {label:p('currency'), value:cal.currency},
      {label:p('zone'), value:cal.zone}, {label:p('weekday'), value:cal.week_start}, {label:p('lag'), value:cal.pay_lag},
    ]}/> : <p className="p-6 text-sm text-muted-foreground">{p('init')}</p>}
    {message && <p role="status" className="px-6 py-3 text-sm">{message}</p>}
    {cal && <details open={employeeId ? true : undefined} className="border-t bg-muted/5"><summary className="cursor-pointer px-6 py-4 text-sm font-medium">{p('assignments')}</summary>
      <AssignmentTable employees={data.employees} currency={cal.currency}/>
      {(!employeeId || data.employees.some(e=>e.assignments.length)) && <div className="border-t p-4 sm:px-6">
      <PayrollActionDialog disabled={!!context.demo} title={p('early')} action={p('publishEnd')} description={p('assignments')} failure={p('earlyError')} submit={async f=>{
        if (context.demo) return
        await endContract(context,{contract:f.get('contract'),end:f.get('end'),reason:f.get('reason')});await reload();say(p('earlyDone'))
      }}>
        <label>{p('early')}<select className="mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm" required name="contract" defaultValue=""><option value="">{p('selectAssignment')}</option>{data.employees.flatMap(e=>e.assignments.map(a=><option key={a.id} value={a.id}>{e.name} · {a.contract_type} · {a.starts}</option>))}</select></label>
        <Field label={p('revisedEnd')} name="end" type="date"/><Field label={p('earlyReason')} name="reason"/></PayrollActionDialog></div>}</details>}
  </FinanceStatementCard>
}
