'use client'

import { useId, useState } from 'react'
import useSWR from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter } from '@/app/components/ui/dialog'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { changeEmployee,findManagers } from '@/app/hr/people-actions'
import type { Branch,DirectoryRow,Scope } from '@/app/hr/people-contract'
import { ListSkeleton } from '@/app/hr/people-skeletons'
import { field,selectStyle,useSave } from '@/app/hr/workspace'

const sections = {profile:'workforce.org.editor.profile',manager:'workforce.org.lines',branch:'workforce.org.editor.branch'} as const
const saveLabels = {profile:'saveProfile',manager:'saveLine',branch:'saveBranch'} as const
export function EmployeeEditor({scope,e,branches,refresh,close,restoreFocus,initialSection='profile'}:{scope:Scope;e:DirectoryRow;branches:Branch[];refresh:()=>Promise<unknown>;close:()=>void;restoreFocus:()=>void;initialSection?:keyof typeof sections}) {
  const { t } = useLocalization()
  const {busy,message,run}=useSave(refresh)
  const formId=useId(), [section,setSection]=useState<keyof typeof sections>(initialSection)
  const [query,setQuery]=useState(''), [term,setTerm]=useState('')
  const candidates=useSWR(term?['manager-search',scope,term]:null,()=>findManagers(scope,term))
  function search(ev:React.FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const next=query.trim()
    if (!next) return
    if (next===term && candidates.error) void candidates.mutate()
    else setTerm(next)
  }
  const label=(key:string)=>t(`workforce.org.editor.${key}`)
  const matches=candidates.data?.filter(m=>m.id!==e.id)
  function save(ev:React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();const f=new FormData(ev.currentTarget)
    if(section==='profile') void run(()=>changeEmployee(scope,{kind:'directory',employee:e.id,name:field(f,'name'),number:field(f,'number'),title:field(f,'title'),department:field(f,'department')}))
    else if(section==='manager') void run(()=>changeEmployee(scope,{kind:'manager',employee:e.id,manager:field(f,'manager')==='none'?null:field(f,'manager'),date:field(f,'date'),reason:field(f,'reason')}))
    else void run(()=>changeEmployee(scope,{kind:'branch',employee:e.id,branch:field(f,'branch'),add:field(f,'mode')==='add'}))
  }
  return <Dialog open onOpenChange={open=>{if(!open && !busy)close()}}><DialogContent size="lg" busy={busy} aria-busy={busy} onCloseAutoFocus={ev=>{ev.preventDefault();restoreFocus()}}>
    <DialogHeader><DialogTitle>{t('workforce.org.editor.title',{name:e.display_name})}</DialogTitle><DialogDescription>{label('description')}</DialogDescription></DialogHeader>
    <DialogBody className="space-y-4 text-sm [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1">
      <label>{t('workforce.org.manage')}<select className={selectStyle} disabled={busy} value={section} onChange={ev=>setSection(ev.target.value as keyof typeof sections)}>
        {Object.entries(sections).map(([key,title])=><option key={key} value={key}>{t(title)}</option>)}
      </select></label>
      <div hidden={section!=='profile'}><form id={`${formId}-profile`} onSubmit={save}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <label>{label('name')}<Input name="name" defaultValue={e.display_name} maxLength={160} required/></label>
        <label>{label('number')}<Input name="number" defaultValue={e.employee_number||''} maxLength={160}/></label>
        <label>{label('titleField')}<Input name="title" defaultValue={e.job_title||''} maxLength={160}/></label>
        <label>{label('department')}<Input name="department" defaultValue={e.department||''} maxLength={160}/></label>
      </fieldset></form></div>
      <div hidden={section!=='manager'} className="space-y-3">
        <form className="flex flex-wrap items-end gap-2" onSubmit={search}>
          <label className="grow">{label('search')}<Input placeholder={label('searchHint')} maxLength={160} required disabled={busy} value={query} onChange={ev=>setQuery(ev.target.value)}/></label>
          <Button type="submit" disabled={busy} variant="outline">{label('find')}</Button>
        </form>
        {term && (candidates.error?<p role="alert">{label('unavailable')}</p>:matches?<p role="status">{t('workforce.org.editor.matches',{count:matches.length})}</p>:<ListSkeleton label={label('searching')}/>)}
        <form id={`${formId}-manager`} onSubmit={save}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          <label>{label('manager')}<select key={term} className={selectStyle} name="manager" required defaultValue=""><option value="" disabled>{label('choose')}</option><option value="none">{t('workforce.org.noManager')}</option>{!candidates.error && matches?.map(m=><option key={m.id} value={m.id}>{m.display_name} · {m.employee_number||m.id}</option>)}</select></label>
          <label>{label('date')}<Input type="date" name="date" required/></label><label>{label('reason')}<Input name="reason" placeholder={label('reasonHint')} required maxLength={500}/></label>
        </fieldset></form>
      </div>
      <div hidden={section!=='branch'}><form id={`${formId}-branch`} onSubmit={save}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <label>{label('branch')}<select className={selectStyle} name="branch" required defaultValue=""><option value="">{label('chooseBranch')}</option>{branches.filter(b=>b.id!==e.location_id).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>{label('change')}<select className={selectStyle} name="mode"><option value="add">{label('add')}</option><option value="remove">{label('remove')}</option></select></label>
      </fieldset></form></div>
      {message&&<p role="status">{message}</p>}
    </DialogBody><DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={close}>{t('common.cancel')}</Button><Button type="submit" form={`${formId}-${section}`} disabled={busy}>{busy?t('workforce.dossier.working'):label(saveLabels[section])}</Button></DialogFooter>
  </DialogContent></Dialog>
}
