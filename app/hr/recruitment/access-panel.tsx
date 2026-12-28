'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { NativeSelect } from '@/app/components/ui/native-select'
import type { Scope } from '../people-contract'
import { delegatedRoles, type Save, type Workspace } from './model'
import { recruitmentMembers } from './actions'
import { Field, field } from './forms'

export function RecruitmentAccess({scope,data,save}:{scope:Scope;data:Workspace;save:Save}) {
  const [user,setUser]=useState('')
  const members=useSWR(['recruitment-members',scope],()=>recruitmentMembers(scope),{revalidateOnMount:true})
  const current=members.data?.find(m=>m.id===user)
  const max=new Date(Date.parse(data.today)+365*86400000).toISOString().slice(0,10)
  return <div className="grid gap-4 text-sm">
    <p>Delegate access to selected openings only. Employment, contracts, publication and privacy controls stay with the owner.</p>
    <Field label="Workspace member"><NativeSelect value={user} onChange={e=>setUser(e.target.value)}>
      <option value="">Select a member</option>
      {members.data?.map(m=><option key={m.id} value={m.id}>{m.name}{m.role?` · ${m.role} until ${m.until}`:''}</option>)}
    </NativeSelect></Field>
    {members.error && <p role="alert">Members unavailable.</p>}
    {current && <form key={user} className="grid gap-3" onSubmit={e=>{
      e.preventDefault()
      const f=new FormData(e.currentTarget)
      const role=delegatedRoles.find(r=>r===f.get('role'))
      if (role) void save({action:'grant',member:user,role,jobs:f.getAll('jobs').map(String),until:field(f,'until')})
    }}>
      <Field label="Role"><NativeSelect name="role" defaultValue={current.role??'recruiter'}>
        <option value="recruiter">Recruiter · applications and scheduling</option>
        <option value="interviewer">Interviewer · assigned interviews and feedback</option>
        <option value="manager">Hiring manager · review and stage decisions</option>
        <option value="approver">Approver · review and approve offer terms</option>
      </NativeSelect></Field>
      <Field label="Last day of access (UTC)"><Input type="date" name="until" min={data.today} max={max} defaultValue={current.until??undefined} required/></Field>
      <fieldset className="max-h-48 space-y-1 overflow-auto"><legend>Openings</legend>
        {data.jobs.map(j=><label key={j.id} className="block"><input type="checkbox" name="jobs" value={j.id} defaultChecked={current.jobs.includes(j.id)}/> {j.title} · {j.location}</label>)}
      </fieldset>
      <Button type="submit">Save access</Button>
      {current.role && <Button type="button" variant="outline" onClick={()=>void save({action:'revoke',member:user})}>Revoke access</Button>}
    </form>}
    <details className="border-t pt-3"><summary className="cursor-pointer">Retention cleanup</summary>
      <form className="mt-3 grid gap-3" onSubmit={e=>{e.preventDefault();void save({action:'purge',confirmed:true})}}>
        <p>Remove names, contact details, resumes, closure reasons and evaluations for up to 100 profiles past retention. Only closed processes or talent-only profiles qualify. Employment and payroll records are not changed.</p>
        <label><input required type="checkbox"/> I reviewed retention and legal holds. This cannot be undone.</label>
        <Button variant="destructive">Remove expired personal details</Button>
      </form>
    </details>
  </div>
}