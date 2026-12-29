'use client'

import type { ReactNode } from 'react'
import useSWR from 'swr'
import { Input } from '@/app/components/ui/input'
import { NativeSelect } from '@/app/components/ui/native-select'
import { Textarea } from '@/app/components/ui/textarea'
import { PropertyRow } from '@/app/leads/components/PropertyRow'
import { readBranches } from '../people-actions'
import type { Scope } from '../people-contract'
import type { Opening, Save } from './model'

type Field = 'title'|'department'|'location'|'description'|'branch'|'capacity'

function BranchEditor({scope,value,change}:{scope:Scope;value:string;change:(id:string)=>void}) {
  const {data,error}=useSWR(['recruitment-branches',scope],()=>readBranches(scope))
  if (error) return <p role="alert">Branches unavailable.</p>
  return <NativeSelect aria-label="Branch" autoFocus value={value} onChange={event=>change(event.target.value)}>
    <option value="" disabled>Select an active branch</option>
    {!data?.some(item=>item.id===value) && <option value={value} disabled>{data?'Inactive branch':'Loading branches…'}</option>}
    {data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
  </NativeSelect>
}

export function JobField({job,field,label,icon,scope,save}:{
  job:Opening; field:Field; label:string; icon:ReactNode; scope?:Scope; save?:Save
}) {
  const {id,revision,slug,title,department,location,description,branch,capacity,filled}=job
  const value=field==='branch'?job.branchName??location:field==='capacity'?`${filled} / ${capacity}`:job[field]
  const maxLength=field==='description'?4000:120
  return <PropertyRow<string> icon={icon} label={label} value={value} multiline editorLayout="stacked"
    readOnly={!save || (field==='branch' && !scope)} editValue={String(job[field])}
    saveOnEnter={field!=='description' && field!=='branch'}
    validate={draft=>{
      if (!draft.trim()) return 'Required'
      if (field==='capacity' && (!Number.isInteger(Number(draft)) || Number(draft)<=filled || Number(draft)>500)) {
        return `Enter ${filled+1}–500 positions.`
      }
      return null
    }}
    renderEditor={(draft,setDraft)=>{
      const props={autoFocus:true,'aria-label':label,value:draft}
      if (field==='branch') return scope && <BranchEditor scope={scope} value={draft} change={setDraft}/>
      if (field==='description') return <Textarea {...props} rows={8} maxLength={maxLength} onChange={e=>setDraft(e.target.value)}/>
      if (field==='capacity') return <Input {...props} aria-label="Positions" type="number" min={filled+1} max={500} onChange={e=>setDraft(e.target.value)}/>
      return <Input {...props} maxLength={maxLength} onChange={e=>setDraft(e.target.value)}/>
    }}
    onCommit={async draft=>{
      if (!save) throw new Error('Job unavailable')
      const next=field==='capacity'?Number(draft):draft.trim()
      if (next===job[field]) return
      await save({action:'edit',id,revision,slug,title,department,location,description,branch,capacity,[field]:next})
    }}/>
}