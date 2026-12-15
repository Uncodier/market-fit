'use client'

import { useId, useState } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Input } from '@/app/components/ui/input'
import { Dialog, DialogContent, DialogBody, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/app/components/ui/dialog'
import { Button } from '@/app/components/ui/button'
import { field,selectStyle,useSave } from './workspace'
import { changeEmployee, type readEnrollments } from './people-actions'
import type { Branch, Scope } from './people-contract'

type Employee=Awaited<ReturnType<typeof readEnrollments>>['employees'][number]
export function Review({scope,employee:e,branches,refresh,close,restoreFocus}:{scope?:Scope;employee:Employee;branches:Branch[];refresh:()=>Promise<unknown>;close:()=>void;restoreFocus:()=>void}) {
  const { t } = useLocalization()
  const formId=useId()
  const [decision,setDecision]=useState(''),{busy,message,run}=useSave(refresh)
  const [payConflict,setPayConflict]=useState(false)
  const legacyEnd=!e.employment_active && e.enrollment_state==='deactivated' && !e.last_employment_day
  const branchName=(id:string|null)=>branches.find(b=>b.id===id)?.name||id||t('workforce.hr.review.none')
  return <Dialog open onOpenChange={open=>{if(!open && !busy)close()}}><DialogContent size="lg" busy={busy} aria-busy={busy} onCloseAutoFocus={ev=>{ev.preventDefault();restoreFocus()}}>
    <DialogHeader><DialogTitle>{e.display_name}</DialogTitle><DialogDescription>{t('workforce.hr.enrollmentsDescription')}</DialogDescription></DialogHeader>
    <DialogBody className="grid gap-3 text-sm">
    <p>{t(`workforce.hr.state.${e.enrollment_state}`)} {e.pending_reason&&`· ${t(`workforce.hr.review.pending.${e.pending_reason}`)}`} · {e.claimed?t('workforce.hr.claimed'):t('workforce.hr.unclaimed')} · {e.employment_active?t('workforce.hr.review.employed'):t('workforce.hr.review.notEmployed')}</p>
    <p>{t('workforce.hr.review.branches',{requested:branchName(e.requested_location_id),current:branchName(e.location_id),source:e.request_channel?t(`workforce.hr.review.channel.${e.request_channel}`):t('workforce.hr.review.employer')})}</p>
    {scope && e.employment_active && <NavigationLink aria-disabled={busy} onClick={event=>{if(busy)event.preventDefault()}} className="underline" href={`/hr/dossier/${e.id}`}>{t('workforce.hr.review.dossier')}</NavigationLink>}
    {e.last_employment_day&&<p>{t('workforce.hr.review.lastDay')}: {e.last_employment_day}</p>}
    {payConflict&&<p role="alert">{t('workforce.hr.review.conflict')}</p>}
    {scope && (legacyEnd || e.employment_active || e.enrollment_state!=='deactivated') && <form id={formId} onSubmit={ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);void run(async()=>{
      setPayConflict(false)
      const reason=field(f,'reason')
      if(decision==='terminated') {
        const result=await changeEmployee(scope,{kind:'terminate',employee:e.id,lastDay:field(f,'lastDay'),reason})
        if(result==='closed_payroll_conflict'){setPayConflict(true);throw new Error('Payroll reconciliation required')}
      } else await changeEmployee(scope,{kind:'decision',employee:e.id,decision,branch:decision==='active'?field(f,'branch'):null,reason})
      setDecision('')
    })}}><fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2 [&_label]:grid [&_label]:gap-1"><select className={selectStyle} aria-label={t('workforce.hr.review.decision',{name:e.display_name})} value={decision} required onChange={ev=>setDecision(ev.target.value)}><option value="">{t('workforce.hr.review.choose')}</option>{e.claimed&&!legacyEnd&&<option value="active">{t('workforce.hr.review.approve')}</option>}{e.enrollment_state==='pending'&&<><option value="verify">{t('workforce.hr.review.verify')}</option><option value="rejected">{t('workforce.hr.review.reject')}</option></>}{e.employment_active&&<><option value="deactivated">{t('workforce.hr.review.deactivate')}</option><option value="terminated">{t('workforce.hr.review.terminate')}</option></>}{legacyEnd&&<option value="terminated">{t('workforce.hr.review.historical')}</option>}</select>
      {decision&&<>{decision==='active'&&<select className={selectStyle} name="branch" aria-label={t('workforce.hr.review.branch')} required defaultValue={e.location_id||e.requested_location_id||''}><option value="">{t('workforce.hr.review.chooseBranch')}</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>}
      <Input name="reason" aria-label={t('workforce.hr.review.reason')} required maxLength={500} placeholder={t('workforce.hr.review.reasonHint')}/>{decision==='terminated'&&<>
        <label>{t('workforce.hr.review.lastDay')}<Input name="lastDay" type="date" required/></label>
        <p>{t('workforce.hr.review.lastDayHint')}</p>
        <label><input required type="checkbox"/> {t('workforce.hr.review.confirm')}</label></>}</>}</fieldset></form>}
    {message&&!payConflict&&<p role="status">{message}</p>}</DialogBody><DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={close}>{t('common.cancel')}</Button>{scope && decision && <Button disabled={busy} type="submit" form={formId}>{t(busy?'workforce.dossier.working':'workforce.hr.review.submit')}</Button>}</DialogFooter></DialogContent></Dialog>
}
