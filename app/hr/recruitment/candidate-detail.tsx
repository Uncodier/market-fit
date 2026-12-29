'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { CandidateSkeleton } from './skeletons'
import { EntityAvatar } from '@/app/components/documents/document-list'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { Tabs, TabsContent } from '@/app/components/ui/tabs'
import type { PeopleSource } from '../demo-people'
import { loadCandidate, saveRecruitment } from './actions'
import { CandidateActions } from './candidate-actions'
import { CandidateDetails } from './candidate-details'
import { CandidateToolbar } from './candidate-toolbar'
import { CandidateActivity, CandidateDocuments, Submissions } from './candidate-views'
import { openingName } from './collections'
import { candidateDemo } from './demo'
import { candidateHref, destinations, jobHref, sectionsFor } from './destinations'
import { Editor, openJobs } from './forms'
import type { Save } from './model'
import { Review } from './review'

type Props = {source:PeopleSource;candidate:string;application?:string;canAccess?:(key:string)=>boolean;initialView?:'Offers'|'CVs'}

export function CandidateDetail({source,candidate,application,canAccess,initialView}:Props) {
  const {demo,scope}=source
  const router=useRouter()
  const [adding,setAdding]=useState(false)
  const [busy,setBusy]=useState(false)
  const [failed,setFailed]=useState(false)
  const [view,setView]=useState<string>(initialView??'Activity')
  const [scheduling,setScheduling]=useState(false)
  const pending=useRef(false)
  const result=useSWR(scope?['recruitment-candidate',scope,candidate,application]:null,
    ()=>loadCandidate(scope,candidate,application),{shouldRetryOnError:false,revalidateOnFocus:true})
  const data=demo?candidateDemo(demo,candidate,application):result.data
  const allowed=data?sectionsFor(data.role,canAccess):[]
  const row=!result.error && allowed.includes('Candidates') ? data?.rows[0] : undefined
  const name=row?.name
  useEffect(()=>{
    if (!name) return
    const previous=document.title
    const update=(title:string)=>window.dispatchEvent(new CustomEvent('breadcrumb:update',{
      detail:{path:candidateHref(candidate),parentTitle:'Candidates',title},
    }))
    document.title=`${name} | Candidates`
    update(name)
    return ()=>{document.title=previous;update('Candidates')}
  },[candidate,name])

  if (result.isLoading) return <CandidateSkeleton/>
  if (!row || !data) return <p className="p-6" role="alert">Candidate unavailable. <Link className="underline" href={destinations.Candidates.href}>Candidates</Link></p>
  const canApply=allowed.includes('Applications')
  const canOffer=allowed.includes('Offers') && data.role==='owner'
  const views=['Activity',...(canApply?['Applications']:[]),...(canOffer?['Offers']:[]),'CVs']
  const active=views.includes(view)?view:'Activity'
  const job=data.jobs.find(job=>job.id===row.job)
  const canViewJob=allowed.includes('Jobs')
  const canAdd=scope && canApply && row.consent && openJobs(data).some(j=>j.active && j.id!==row.job)
  const canProgress=!!job?.active && ['Open','Paused','Internal'].includes(job.state)
  const save:Save=async change=>{
    if (!scope || pending.current) return
    pending.current=true;setBusy(true);setFailed(false)
    try {
      const id=await saveRecruitment(scope,change)
      setAdding(false)
      setScheduling(false)
      if (change.action==='apply') router.push(candidateHref(candidate,id))
      else if (change.action==='forget') router.replace(destinations.Candidates.href)
      else await result.mutate()
    } catch {setFailed(true)} finally {pending.current=false;setBusy(false)}
  }
  const error=failed && <p role="alert" className="text-sm text-destructive">Change not confirmed. Refresh and check this application before retrying.</p>
  const reviewProps={row,data,scope,save,canApply,canOffer,refresh:()=>void result.mutate(),add:()=>{setFailed(false);setAdding(true)}}
  return <main className="workspace-collection min-w-0 flex-1 p-0">
    <Tabs value={active} onValueChange={setView}>
      <CandidateToolbar {...{views,active,row,save,canApply,canOffer,canProgress}} busy={busy || !!demo}
        onView={setView} schedule={()=>{setView('Activity');setScheduling(true)}}/>
      <div className="px-4 py-5 lg:px-8">
        <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <EntityAvatar name={row.name} className="h-11 w-11 text-sm"/>
            <div className="min-w-0">
              <h1 title={row.name} className="truncate text-xl font-semibold leading-tight">{row.name}</h1>
              <h2 className="mt-0.5 truncate text-sm text-muted-foreground">{job && canViewJob ?
                <Link href={jobHref(job.id)} className="hover:underline">{job.title}</Link> : openingName(row,data)}</h2>
              <p className="mt-1 truncate text-xs text-muted-foreground/80">Submitted {row.created.slice(0,10)}{job && ` · ${job.location}`}</p>
            </div>
          </div>
          <CandidateActions key={`${row.id}:${row.version}`} {...{row,data,busy,failed,save,canOffer}}
            preview={!!demo} onView={setView} add={canAdd?reviewProps.add:undefined}/>
        </header>
        {!adding && error}
        <div className="mt-5 flex flex-col border-t border-border/50 lg:flex-row">
          <div className="w-full min-w-0 pt-5 [overflow-wrap:anywhere] lg:flex-1 lg:pr-8">
            <TabsContent value="Activity" className="mt-0 space-y-6">
              <CandidateActivity {...{data,row,scope,canOffer}}/>
              <fieldset disabled={busy} className="min-w-0">
                <Review key={`${data.role}:${row.id}:${row.version}`} {...reviewProps} candidateView="activity"
                  scheduling={scheduling} onScheduling={setScheduling}/>
              </fieldset>
              {canApply && data.submissions.length>1 && <Submissions data={data}/>}
            </TabsContent>
            {canApply && <TabsContent value="Applications" className="mt-0"><Submissions data={data}/></TabsContent>}
            {canOffer && <TabsContent value="Offers" className="mt-0 space-y-6">
              <CandidateDocuments kind="Offers" {...{scope,data,row}}/>
              {scope && <fieldset disabled={busy} className="min-w-0 max-w-xl">
                <Review key={`${row.id}:${row.version}`} {...reviewProps} candidateView="offers"/>
              </fieldset>}
            </TabsContent>}
            <TabsContent value="CVs" className="mt-0"><CandidateDocuments kind="CVs" {...{scope,data,row}}/></TabsContent>
          </div>
          <CandidateDetails key={`${row.id}:${canViewJob}`} {...{data,canApply,canViewJob}}/>
        </div>
      </div>
    </Tabs>
    {scope && adding && canApply && row.consent && <Dialog open onOpenChange={open=>{if (!busy) setAdding(open)}}>
      <DialogContent busy={busy} className="max-h-[90dvh] overflow-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>New application</DialogTitle><DialogDescription>{row.name}</DialogDescription></DialogHeader>
        {error}
        <fieldset disabled={busy}><Editor mode="New application" candidate={row} scope={scope} save={save}
          data={{...data,jobs:data.jobs.filter(j=>j.active && j.id!==row.job)}}/></fieldset>
      </DialogContent>
    </Dialog>}
  </main>
}