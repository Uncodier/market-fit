'use client'

import { useState, type ReactNode } from 'react'
import useSWR from 'swr'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { Button } from '@/app/components/ui/button'
import { NativeSelect } from '@/app/components/ui/native-select'
import { readBranches } from '../people-actions'
import type { Scope } from '../people-contract'
import { slugPattern, type Application, type Opening, type Save, type Workspace } from './model'

export function Field({label,children}:{label:string;children:ReactNode}) {
  return <label className="grid gap-1 text-sm font-medium">{label}{children}</label>
}
export const field = (data:FormData,name:string) => String(data.get(name) ?? '').trim()
export const openJobs = (data:Workspace) => data.jobs.filter(j=>j.state==='Open'||j.state==='Internal')

export function Editor({ mode, data, scope, save, candidate, job }: {
  mode:'Settings'|'New job'|'New application'|'Edit job'; data:Workspace; scope:Scope; save:Save; candidate?:Application; job?:Opening
}) {
  const {portal} = data
  const [request] = useState(()=>crypto.randomUUID())
  const editingJob=mode==='New job'||mode==='Edit job'
  const branches = useSWR(editingJob?['recruitment-branches',scope]:null,()=>readBranches(scope))
  const settings=mode==='Settings'
  function submit(f:FormData) {
    const value=(key:string)=>field(f,key)
    if (settings) return save({action:'portal',slug:value('slug'),revision:portal?.revision,name:value('name'),
      about:value('about'),notice:value('notice'),talent:f.has('talent'),published:f.has('published'),retention:Number(value('retention'))})
    if (editingJob) {
      const fields={slug:value('slug'),title:value('title'),department:value('department'),branch:value('branch'),
        location:value('location'),description:value('description'),capacity:Number(value('capacity'))}
      return job?save({...fields,action:'edit',id:job.id,revision:job.revision}):save({...fields,action:'job',internal:f.has('internal')})
    }
    const person=candidate?{candidate:candidate.candidate}:{name:value('name'),email:value('email')}
    return save({action:'apply',job:value('job'),resume:value('resume'),request,...person})
  }
  return <form className="grid gap-4" onSubmit={e=>{e.preventDefault();void submit(new FormData(e.currentTarget))}}>
    {mode!=='New application' && <Field label={settings?'Employer URL slug (permanent)':'Job URL slug (permanent)'}>
      <Input name="slug" required pattern={slugPattern} placeholder="lowercase-with-hyphens" title="2–63 lowercase letters, digits or hyphens" readOnly={settings ? !!portal : !!job} defaultValue={settings?portal?.slug:job?.slug}/>
    </Field>}
    {settings ? <>
      <Field label="Public employer name"><Input name="name" required maxLength={120} defaultValue={portal?.name}/></Field>
      <Field label="About the employer"><Textarea name="about" required maxLength={2000} defaultValue={portal?.about}/></Field>
      <Field label="Privacy notice and retention policy"><Textarea name="notice" required maxLength={2000} defaultValue={portal?.notice}/></Field>
      <Field label="Retention after last closed process or talent submission (days)"><Input name="retention" type="number" required min={30} max={1095} defaultValue={portal?.retention??365}/></Field>
      <label><input type="checkbox" name="talent" defaultChecked={portal?.talent}/> Accept spontaneous applications</label>
      <label><input type="checkbox" name="published" defaultChecked={portal?.published}/> Publish the profile and all open public jobs</label>
    </> : editingJob ? <>
      <Field label="Job title"><Input name="title" required maxLength={120} defaultValue={job?.title}/></Field>
      <Field label="Public location"><Input name="location" required maxLength={120} defaultValue={job?.location}/></Field>
      <Field label="Public description"><Textarea name="description" required maxLength={4000} defaultValue={job?.description}/></Field>
      <Field label="Department"><Input name="department" required maxLength={120} defaultValue={job?.department}/></Field>
      <Field label="Branch"><NativeSelect key={branches.data?'ready':'loading'} name="branch" required defaultValue={job?.branch}><option value="">Select an active branch</option>
        {branches.data?.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
      </NativeSelect></Field>
      {branches.error && <p role="alert">Branches unavailable.</p>}
      <Field label="Positions"><Input type="number" min={(job?.filled??0)+1} max={500} required defaultValue={job?.capacity??1} name="capacity"/></Field>
      {!job && <label><input name="internal" type="checkbox"/> Internal only (never published)</label>}
    </> : <>
      {candidate ? <p>{candidate.name} · {candidate.email}</p> : <>
        <Field label="Applicant name"><Input name="name" required maxLength={120}/></Field>
        <Field label="Email"><Input type="email" name="email" required maxLength={254}/></Field>
      </>}
      <Field label="Opening"><NativeSelect required name="job" defaultValue={openJobs(data).length===1?openJobs(data)[0].id:''}><option value="">Choose an opening</option>
        {openJobs(data).filter(j=>!candidate||candidate.job!==j.id).map(j=><option key={j.id} value={j.id}>{j.title}</option>)}
      </NativeSelect></Field>
      <Field label="Submitted resume (text)"><Textarea name="resume" required maxLength={6000}/></Field>
      <label><input type="checkbox" required/> I have permission to record this application.</label>
    </>}
    <Button type="submit" data-permission={mode==='New application'?'allow':undefined}>{settings?'Save settings':mode==='New job'?'Create opening':job?'Save revision':'Record application'}</Button>
  </form>
}