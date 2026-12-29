'use client'

import { RowMenu } from '../row-menu'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Button } from '@/app/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/app/components/ui/dropdown-menu'
import { Archive, Briefcase, Eye, Globe, MoreHorizontal, Pause, Pencil, Play } from '@/app/components/ui/icons'
import { ProgressiveStatusBar } from '@/app/components/ui/progressive-status-bar'
import type { Opening, Save, Workspace } from './model'

type State=Opening['state']
type Transition='Open'|'Paused'|'Closed'
const styles:Record<State,string>={
  Draft:'bg-muted',Internal:'bg-blue-500',Open:'bg-emerald-500',Filled:'bg-emerald-500',
  Paused:'bg-amber-100 text-amber-900',Closed:'bg-red-500',
}
const icons={Open:Play,Paused:Pause,Closed:Archive}

export function canEdit(job:Opening) {
  return ['Draft','Closed','Internal'].includes(job.state)
}

// Filled is derived from hires. An internal job never becomes a public opening.
function transitions(job:Opening):Transition[] {
  switch (job.state) {
    case 'Draft': case 'Closed': return ['Open']
    case 'Open': return ['Paused','Closed']
    case 'Paused': return ['Open','Closed']
    default: return []
  }
}

type Props={job:Opening;data:Workspace;save?:Save}

function publication({job,data,save}:Props) {
  const options=transitions(job)
  const enabled=options.filter(state=>save && data.role==='owner' &&
    (state!=='Open' || (job.active && job.filled<job.capacity)))
  const publicUrl=data.portal?.published && job.active && ['Open','Paused'].includes(job.state)
    ? `/jobs/${data.portal.slug}/${job.slug}` : undefined
  function change(state:State) {
    const target=enabled.find(next=>next===state)
    if (target && save) void save({action:'publish',id:job.id,revision:job.revision,state:target})
  }
  const labels={Open:job.state==='Draft'?'Publish':'Reopen',Paused:'Pause intake',Closed:'Unpublish'}
  return {options,enabled,change,labels,publicUrl}
}

export function JobStatus(props:Props) {
  const {enabled,change}=publication(props)
  const current=props.job.state
  const internal=current==='Internal'
  const path:State[]=internal?['Internal','Filled']:['Draft','Open','Filled']
  const outcomes:State[]=internal?[]:['Paused','Closed']
  return <div role="group" aria-label="Job status" className="flex max-w-[55%] shrink-0 items-center overflow-x-auto">
    <ProgressiveStatusBar<State> current={current} forwardPath={path} outcomes={outcomes}
      failureOutcomes={['Closed']} styles={styles} labels={state=>state} onChange={change}
      disabled={!enabled.length} disabledStatuses={[...path,...outcomes].filter(state=>!enabled.some(next=>next===state))}/>
  </div>
}

type Actions=Props & {edit:(id:string)=>void}

function ManagementItems({job,edit,save,menu}:{job:Opening;edit:Actions['edit'];save?:Save;menu:ReturnType<typeof publication>}) {
  const {options,enabled,labels,change}=menu
  return <>
    {canEdit(job) && <DropdownMenuItem disabled={!save} onSelect={()=>edit(job.id)}>
      <Pencil className="mr-2 size-4"/>Edit job
    </DropdownMenuItem>}
    {options.map(state=>{
      const Icon=icons[state]
      return <DropdownMenuItem key={state} disabled={!enabled.includes(state)} onSelect={()=>change(state)}>
        <Icon className="mr-2 size-4"/>{labels[state]}
      </DropdownMenuItem>
    })}
  </>
}

export function JobActions(props:Actions) {
  const {job,data,save}=props
  if (!save || data.role!=='owner') return null
  const menu=publication(props)
  if (!canEdit(job) && !menu.publicUrl && !menu.options.length) return null
  return <RowMenu label={`Job actions: ${job.title}`}>
    {menu.publicUrl && <DropdownMenuItem asChild>
      <Link href={menu.publicUrl}><Globe className="mr-2 size-4"/>View public job</Link>
    </DropdownMenuItem>}
    <ManagementItems {...props} menu={menu}/>
  </RowMenu>
}

export function JobIdentityActions(props:Actions & {create?:ReactNode;preview:()=>void;demo:boolean;busy:boolean}) {
  const {job,data,edit,create,preview,demo,busy,save}=props
  const menu=publication(props)
  const {publicUrl}=menu
  const owner=data.role==='owner'
  return <div role="group" aria-label="Job actions" className="flex shrink-0 flex-wrap items-center gap-1">
    {publicUrl ? <Button asChild variant="ghost" size="sm" className="h-8">
      <Link href={publicUrl} prefetch={false} target="_blank" rel="noopener noreferrer">
        <Globe className="mr-1.5 size-3.5"/>{demo?'Preview job':'View public job'}
      </Link>
    </Button> : <Button variant="ghost" size="sm" className="h-8" disabled={busy} onClick={preview}>
      <Eye className="mr-1.5 size-3.5"/>Preview description
    </Button>}
    {create}
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" title="Options" disabled={busy}>
          <span className="sr-only">Open menu</span><MoreHorizontal className="size-4"/>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={()=>document.getElementById('job-details-aside')?.scrollIntoView({behavior:'smooth',block:'start'})}>
          <Briefcase className="mr-2 size-4"/>View details
        </DropdownMenuItem>
        {owner && <ManagementItems job={job} edit={edit} save={save} menu={menu}/>}
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
}