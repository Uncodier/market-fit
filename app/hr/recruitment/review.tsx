'use client'

import { useDeferredValue, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { ListSkeleton } from '../people-skeletons'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { NativeSelect } from '@/app/components/ui/native-select'
import { RelationSelect, type RelationSelectValue } from '@/app/components/ui/relation-select'
import { SelectorListSkeleton } from '@/app/components/ui/selector-list-skeleton'
import { currencies, rateUnit } from '@/lib/payroll/contracts'
import { readEmployeePayroll } from '@/app/employee/actions'
import { readBranches, readOrgDirectory } from '../people-actions'
import type { Scope } from '../people-contract'
import { ContractForm } from '../contracts/form'
import { assignHiringTerms, recruitmentMembers, reviewSubmission } from './actions'
import { Field, field, openJobs } from './forms'
import { candidateHref } from './destinations'
import type { Application, Save, Workspace } from './model'

type Props = { row:Application; data:Workspace; scope?:Scope; save:Save }

function ConfirmHire({row,data,scope,save}: Props & {scope:Scope}) {
  const [existing,setExisting]=useState(true)
  const [choice,setChoice]=useState<RelationSelectValue>(null)
  const [query,setQuery]=useState('')
  const search=useDeferredValue(query.trim())
  const branches=useSWR(['recruitment-branches',scope],()=>readBranches(scope))
  const [selected,setSelected]=useState<{number:string|null;department:string|null;title:string|null;branch:string|null}>()
  const [mismatch,setMismatch]=useState(false)
  const branchName=(id:string|null)=>branches.data?.find(b=>b.id===id)?.name ?? 'Not assigned'
  const result=useSWR(search?['hire-directory',scope,search]:null,
    ()=>readOrgDirectory(scope,{search,status:'all',department:null},0))
  const job=data.jobs.find(j=>j.id===row.job)
  if (!row.offer || !job) return null
  if (row.offer.starts>data.today) return <p>Confirm employment on or after {row.offer.starts} (UTC).</p>
  if (!['Open','Paused','Internal'].includes(job.state)) return <p>Opening unavailable for hiring.</p>
  const match=choice?.mode==='existing'?choice.id:undefined
  const offer=row.offer.id
  return <form className="grid gap-3 rounded-lg border p-4" onSubmit={e=>{
    e.preventDefault()
    if (existing && !match) return
    const base={id:row.id,version:row.version,offer,action:'hire' as const,confirmed:true as const}
    const verifiedEmail=field(new FormData(e.currentTarget),'verifiedEmail').toLowerCase()
    if (!existing && verifiedEmail!==row.email.toLowerCase()) {setMismatch(true);return}
    setMismatch(false)
    void save(existing && match ? {...base,mode:'existing',employee:match}:{...base,mode:'new',manager:match,verifiedEmail})
  }}>
    <h3 className="font-semibold">Confirm employment</h3>
    <p>Proposed: {job.title} · {job.department} · {branchName(job.branch)} · {row.offer.starts}</p>
    <NativeSelect aria-label="Employee match" value={existing?'existing':'new'} onChange={e=>{
      setExisting(e.target.value==='existing');setChoice(null);setQuery('');setSelected(undefined);setMismatch(false)
    }}>
      <option value="existing">Link an existing employee</option><option value="new">Create a new employee</option>
    </NativeSelect>
    <RelationSelect key={String(existing)} label={existing?'Existing employee':'Manager (optional)'} value={choice} onValueChange={value=>{
      setChoice(value)
      const person=value?.mode==='existing' && result.data?.employees.find(e=>e.id===value.id)
      setSelected(person?{number:person.employee_number,title:person.job_title,department:person.department,branch:person.location_id}:undefined)
    }}
      allowCreate={false} filterOptions={false} onSearchChange={setQuery} placeholder="Search employees"
      emptyMessage={result.isLoading && !result.error ? <SelectorListSkeleton kind="member" label="Searching employees"/> : undefined}
      options={(result.data?.employees ?? []).map(e=>({id:e.id,label:e.display_name,disabled:!e.employment_active,
        description:[e.employee_number,e.department,branchName(e.location_id),e.employment_active?'Active':'Terminated'].filter(Boolean).join(' · ')}))}/>
    {existing && selected && <p>Current: {[selected.number,selected.title,selected.department,branchName(selected.branch)].filter(Boolean).join(' · ')}</p>}
    {result.error && <p role="alert">Directory unavailable. Check employee records before continuing.</p>}
    <p>{existing?'This fills a position without changing the existing directory, branch or payroll.':'Creates an active HR profile now. Attendance and payroll are not activated.'}</p>
    {!existing && <>
      <Field label="Re-enter the email independently verified by HR"><Input name="verifiedEmail" autoComplete="off" type="email" required onChange={()=>setMismatch(false)}/></Field>
      {mismatch && <p role="alert">Email does not match the submission. Review the identity before continuing.</p>}
      <p>The verified mailbox can claim this profile. Attendance requires separate approval. Reporting starts today.</p>
    </>}
    <label key={`${existing}:${match}`}><input type="checkbox" required/> I verified the identity, branch, start date and employee match.</label>
    <Button disabled={!branches.data?.some(b=>b.id===job.branch) || !!result.error || (existing && !match)}>Confirm hire</Button>
  </form>
}

function Terms({scope,row,save,refresh}:Props & {scope:Scope;refresh:()=>void}) {
  const [creating,setCreating]=useState(false)
  const {data,error,mutate}=useSWR(['hire-terms',scope,row.employee],()=>readEmployeePayroll(scope,row.employee))
  const person=data?.employees.find(e=>e.id===row.employee)
  const offer=row.offer
  if (error) return <p role="alert">Review terms in HR Contracts before retrying.</p>
  if (!data) return <ListSkeleton label="Checking employment terms"/>
  if (!person || !offer || !data.calendar || offer.currency!==data.calendar.currency) return <p>Check the employee and payroll currency in HR before assigning terms.</p>
  const link=(contract:string)=>save({action:'contract',contract,id:row.id,version:row.version})
  return <div className="grid gap-3">
    <p>Contract pending. Verify the employee, dates and rate before linking.</p>
    {person.assignments.map(a=><div key={a.id} className="flex flex-wrap items-center gap-2">
      <Link href={`/hr/contracts/${a.id}`} className="underline">{a.contract_type} · {a.starts} · {a.rate} / {a.rate_unit}</Link>
      {a.starts<=offer.starts && a.ends>=offer.starts && a.rate===offer.rate && a.rate_unit===offer.unit &&
        <Button variant="outline" onClick={()=>void link(a.id)}>Link contract</Button>}
    </div>)}
    <Button onClick={()=>setCreating(true)}>Review new contract</Button>
    {creating && <ContractForm context={scope} currency={data.calendar.currency} hire={{...offer,employee:person.id,name:person.name,
      assign:values=>assignHiringTerms(scope,row.id,row.version,person.id,values)}}
      onClose={()=>setCreating(false)} onSaved={()=>{setCreating(false);void mutate();refresh()}}/>}
  </div>
}

export function Review(props:Props & {add:()=>void;refresh:()=>void;showProfiles?:boolean;canApply?:boolean;
  candidateView?:'activity'|'offers';canOffer?:boolean;scheduling?:boolean;onScheduling?:(open:boolean)=>void}) {
  const {row,data,scope,save,add}=props
  const {id,version,offer,stage}=row
  const [show,setShow]=useState(false)
  const [now]=useState(()=>Date.now())
  const details=useSWR(scope && show?['review',scope,data.role,id,version]:null,()=>reviewSubmission(scope,id),{revalidateOnFocus:true,revalidateOnMount:true,dedupingInterval:0})
  const owner=!!scope && data.role==='owner'
  const active=['Applied','Screening','Interview'].includes(stage)
  const opening=data.jobs.find(j=>j.id===row.job)
  const progressing=active && opening?.active && ['Open','Paused','Internal'].includes(opening.state)
  const canSchedule=owner || (!!scope && data.role==='recruiter')
  const offersOnly=props.candidateView==='offers'
  const showOffer=props.canOffer!==false && props.candidateView!=='activity'
  const members=useSWR(owner && active && !offersOnly?['recruitment-members',scope]:null,()=>recruitmentMembers(scope))
  const interviewers=members.data?.filter(m=>m.role==='interviewer' && row.job && m.jobs.includes(row.job) && m.until && m.until>=data.today)??[]
  function slot(interview?:Application['interviews'][number]) {
    return <form className="grid gap-2" onSubmit={e=>{
      e.preventDefault()
      const f=new FormData(e.currentTarget)
      const date=new Date(field(f,'starts'))
      if (!Number.isFinite(date.getTime())) return
      const values={id,version,starts:date.toISOString(),minutes:Number(f.get('minutes')),interviewer:field(f,'interviewer')||undefined}
      void save(interview?{...values,action:'reschedule',interview:interview.id}:{...values,action:'interview'})
    }}>
      <Field label={`Interview time · ${Intl.DateTimeFormat().resolvedOptions().timeZone}`}><Input name="starts" type="datetime-local" required/></Field>
      <Field label="Duration (minutes)"><Input name="minutes" type="number" min={15} max={240} required defaultValue={interview?(Date.parse(interview.ends)-Date.parse(interview.starts))/60000:60}/></Field>
      <Field label="Interviewer"><NativeSelect name="interviewer" defaultValue={interview?.interviewer??''}>
        <option value="">Myself</option>{interviewers.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </NativeSelect></Field>
      <Button data-permission="allow" variant="outline">{interview?'Reschedule':'Schedule'} without sending an invitation</Button>
    </form>
  }
  return <div className="grid gap-4 text-sm">
    {!props.candidateView && <p>{stage}{row.email && ` · ${row.email} · ${row.consent?'Future contact permitted':stage==='Talent'?'Contact withdrawn':'This application only'}`}</p>}
    {!offersOnly && row.closed_reason && <p>Closure reason: {row.closed_reason}</p>}
    {row.erased && <p>Personal details removed.</p>}
    {!props.candidateView && !row.erased && data.role!=='interviewer' && <Button variant="outline" type="button" onClick={()=>setShow(!show)}>{show?'Hide':'Review'} {data.role==='approver'?'offer revisions':data.role==='manager'?'feedback and activity':'resume and activity'}</Button>}
    {show && <div className="whitespace-pre-wrap break-words rounded-lg bg-muted p-4">
      {!scope?'Sample resume · Experience in customer operations.':details.error?'Review unavailable.':details.data && !details.isValidating?
        <div className="grid gap-2"><p>{details.data.resume}</p><p>{details.data.feedback.join('\n')}</p><p>{details.data.history.join(' → ')}</p>
          {props.showProfiles && details.data.submissions?.map(a=><Link className="underline" key={a.id} href={candidateHref(row.candidate,a.id)}>{a.title} · {a.stage}</Link>)}
          {details.data.versions?.map((o,i)=><p key={i}>{o.state} · {o.rate} {o.currency} / {o.unit} · {o.starts}</p>)}
        </div>:<ListSkeleton label="Loading review"/>}
    </div>}
    {!offersOnly && <>
    {!props.candidateView && canSchedule && props.canApply!==false && row.consent && openJobs(data).some(j=>j.active && j.id!==row.job) && <Button variant="outline" onClick={add}>Record another application</Button>}
    {owner && !row.erased && <details><summary className="cursor-pointer">Privacy and consent{row.due?' · Retention due':''}</summary>
      {row.consent && <Button type="button" variant="outline" onClick={()=>void save({action:'unsubscribe',id,confirmed:true})}>Revoke future contact</Button>}
      {!active && stage!=='Offer' && <form className="mt-3 grid gap-2" onSubmit={e=>{e.preventDefault();void save({action:'forget',id,confirmed:true})}}>
        <label><input type="checkbox" required/> Remove personal details across all closed submissions for this profile. This cannot be undone. Any active process blocks removal.</label>
        <Button variant="destructive">Remove personal details</Button>
      </form>}
    </details>}
    {row.interviews.map(i=><div className="grid gap-2 rounded-lg border p-3" key={i.id}>
      <p>Interview · {new Date(i.starts).toLocaleString()} – {new Date(i.ends).toLocaleTimeString()} · {i.cancelled?'Cancelled':i.rating?`${i.rating}/5`:Date.parse(i.ends)<=now?(stage==='Interview'?'Feedback due':'Completed'):Date.parse(i.starts)<=now?'In progress':'Scheduled'}</p>
      {canSchedule && !i.cancelled && active && Date.parse(i.starts)>now && <>
        {progressing && <details><summary className="cursor-pointer">Change appointment</summary>{slot(i)}</details>}
        <Button variant="outline" onClick={()=>void save({action:'cancel_interview',id,version,interview:i.id})}>Cancel interview</Button>
      </>}
      {scope && i.interviewer===scope.actor && stage==='Interview' && !i.cancelled && !i.rating && Date.parse(i.ends)<=now && <form className="grid gap-2" onSubmit={e=>{
        e.preventDefault();const f=new FormData(e.currentTarget)
        void save({action:'evaluate',id,version,interview:i.id,rating:Number(f.get('rating')),evidence:field(f,'evidence')})
      }}>
        <Field label="Rating (1–5)"><Input type="number" min={1} max={5} name="rating" required/></Field>
        <Field label="Job-related evidence"><Textarea name="evidence" required maxLength={2000}/></Field><Button data-permission="allow">Submit feedback</Button>
      </form>}
    </div>)}
    {showOffer && offer && <div className="rounded-lg bg-muted p-4"><p className="font-semibold">{offer.state} · {offer.rate} {offer.currency} / {offer.unit}</p>
      <p>Starts {offer.starts} · Offer expires {offer.expires}</p></div>}
    {!props.candidateView && scope && (canSchedule || data.role==='manager') && stage==='Applied' && <Button variant="outline" onClick={()=>void save({action:'stage',stage:'Screening',id,version})}>Start screening</Button>}
    {scope && ((active && (canSchedule || data.role==='manager')) || (owner && props.canOffer!==false && stage==='Offer' && offer)) && <details>
      <summary className="cursor-pointer">Close application{stage==='Offer'?' and cancel offer':''}</summary>
      <form className="mt-2 grid gap-2" onSubmit={e=>{
        e.preventDefault();const f=new FormData(e.currentTarget);const reason=field(f,'reason')
        const outcome=f.get('outcome')==='Withdrawn'?'Withdrawn':'Rejected'
        void save(stage==='Offer' && offer?{action:'resolve',offer:offer.id,id,version,reason,outcome}:{action:'stage',stage:outcome,id,version,reason})
      }}>
        <Field label="Outcome"><NativeSelect name="outcome"><option>Withdrawn</option><option>Rejected</option></NativeSelect></Field>
        <Field label="Reason"><Input name="reason" required maxLength={300}/></Field>
        <Button data-permission="allow" variant="destructive">Confirm closure</Button>
      </form>
    </details>}
    {canSchedule && progressing && <details open={props.scheduling} className="scroll-mt-40"
      onToggle={event=>{
        const panel=event.currentTarget
        props.onScheduling?.(panel.open)
        if (panel.open && props.scheduling) panel.scrollIntoView?.({block:'nearest'})
      }}><summary className="cursor-pointer">Schedule interview</summary>{slot()}</details>}
    </>}
    {showOffer && <>
    {owner && progressing &&
      <details open={offersOnly || undefined}><summary className="cursor-pointer font-medium">Prepare or record an offer</summary>
        <form className="mt-3 grid grid-cols-2 gap-3" onSubmit={e=>{
          e.preventDefault();const f=new FormData(e.currentTarget)
          void save({action:'offer',id,version,draft:!f.has('sent'),starts:field(f,'starts'),expires:field(f,'expires'),rate:Number(f.get('rate')),
            unit:rateUnit.parse(f.get('unit')),currency:currencies.find(c=>c===f.get('currency'))!})
        }}>
          <Field label="Rate"><Input type="number" required name="rate" min="0.0001" step="0.0001" max="10000000"/></Field>
          <Field label="Currency"><NativeSelect name="currency">{currencies.map(c=><option key={c}>{c}</option>)}</NativeSelect></Field>
          <Field label="Rate unit"><NativeSelect name="unit">{rateUnit.options.map(c=><option key={c}>{c}</option>)}</NativeSelect></Field>
          <Field label="Start date"><Input type="date" required name="starts"/></Field>
          <Field label="Expiry"><Input type="date" required name="expires" min={data.today}/></Field>
          <label className="col-span-2"><input name="sent" type="checkbox"/> Already sent outside the app (skip draft)</label>
          <Button className="col-span-2">Save offer</Button>
        </form>
      </details>}
    {(owner || (scope && data.role==='approver')) && offer?.state==='Draft' && <Button data-permission="allow" onClick={()=>void save({action:'approve',id,version,offer:offer.id})}>Approve terms</Button>}
    {owner && offer?.state==='Approved' && !offersOnly && <Button onClick={()=>void save({action:'send',id,version,offer:offer.id})}>Mark as sent externally</Button>}
    {owner && offer && ['Draft','Approved','Expired'].includes(offer.state) && <Button variant="outline" onClick={()=>void save({action:'respond',id,version,offer:offer.id,state:'Withdrawn'})}>Withdraw to revise</Button>}
    {owner && offer?.state==='Sent' && <div className="flex flex-wrap gap-2">{(['Accepted','Declined','Withdrawn'] as const).map(state=>
      <Button key={state} variant="outline" disabled={offer.expires<data.today && state!=='Withdrawn'}
        onClick={()=>void save({action:'respond',id,version,offer:offer.id,state})}>Record {state}</Button>)}</div>}
    {owner && scope && stage==='Offer' && offer?.state==='Accepted' && <ConfirmHire {...props} scope={scope}/>}
    </>}
    {!offersOnly && <>
    {row.employee && <div className="flex gap-3">
      <Button asChild><Link href={`/employee/${row.employee}`}>Open employee</Link></Button>
      {row.contract && <Button asChild variant="outline"><Link href={`/hr/contracts/${row.contract}`}>Open contract</Link></Button>}
    </div>}
    {scope && props.canOffer!==false && row.employee && !row.contract && <Terms {...props} scope={scope}/>}
    </>}
  </div>
}