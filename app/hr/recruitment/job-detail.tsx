'use client'

import { useEffect, type ReactNode } from 'react'
import { EntityAvatar } from '@/app/components/documents/document-list'
import { Briefcase, Building, CalendarDays, Globe, MapPin, Users } from '@/app/components/ui/icons'
import { Progress } from '@/app/components/ui/progress'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { PropertyRow } from '@/app/leads/components/PropertyRow'
import type { Scope } from '../people-contract'
import { JobField } from './job-field'
import { canEdit, JobIdentityActions, JobStatus } from './job-actions'
import { destinations, type Section } from './destinations'
import type { Opening, Save, Workspace } from './model'

type Props = {
  scope?:Scope; job:Opening; data:Workspace; section:Section; sections:Section[]; navigate:(section:Section)=>void
  save?:Save; edit:(id:string)=>void; create?:ReactNode; children:ReactNode
  tools?:ReactNode; preview:()=>void; demo:boolean; busy:boolean
}

export function JobDetail({scope,job,data,section,sections,navigate,save,edit,create,children,tools,preview,demo,busy}:Props) {
  const fields={job,scope,save:!demo && !busy && data.role==='owner' && canEdit(job)?save:undefined}
  const path=`${destinations.Jobs.href}/${job.id}`
  useEffect(()=>{
    const previous=document.title
    document.title=`${job.title} | Jobs`
    // On a direct entry, let the navigation history register the route first.
    const timer=setTimeout(()=>window.dispatchEvent(new CustomEvent('breadcrumb:update',{
      detail:{path,title:job.title,parent:{path:destinations.Jobs.href,title:'Jobs'}},
    })),0)
    return ()=>{clearTimeout(timer);document.title=previous}
  },[job.title,path])
  const change=(value:string)=>{
    const next=sections.find(s=>s===value)
    if (next && next!==section) navigate(next)
  }
  const publication=job.state==='Internal'?'Internal only':!job.active?'Inactive branch':!data.portal?.published?'Offline':
    job.state==='Open'?'Published':job.state==='Paused'?'Intake paused':'Not published'
  return <Tabs value={section} onValueChange={change} className="min-w-0 flex-1">
    <StickyHeader>
      <div className="flex w-full min-w-0 items-center justify-between gap-2 md:gap-4">
        <ResponsiveTabsList tabs={sections.map(value=>({value,label:value}))} activeTab={section} onTabChange={change}
          aria-label="Job views" className="w-auto max-w-full flex-1" containerClassName="min-w-0 flex-1"/>
        {tools}
        <JobStatus job={job} data={data} save={!demo && !busy ? save : undefined}/>
      </div>
    </StickyHeader>
    <div className="px-4 py-5 lg:px-8">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <EntityAvatar name={job.title} className="h-11 w-11 text-sm"/>
          <h1 title={job.title} className="truncate text-xl font-semibold leading-tight">{job.title}</h1>
        </div>
        <JobIdentityActions {...{job,data,edit,create,preview,demo,busy}} save={!demo && !busy ? save : undefined}/>
      </header>
      <div className="mt-5 flex flex-col border-t border-border/50 lg:flex-row">
        <div className="w-full min-w-0 pt-5 lg:flex-1 lg:pr-8">
          <TabsContent value={section} className="mt-0 space-y-5 pt-0">
            {children}
          </TabsContent>
        </div>
        <aside aria-label="Job details" className="mt-5 w-full shrink-0 border-t border-border/50 pt-5 lg:mt-0 lg:w-[340px] lg:border-l lg:border-t-0 lg:pl-8 xl:w-[380px]">
          <Tabs id="job-details-aside" defaultValue="summary" className="scroll-mt-24 lg:sticky lg:top-[calc(var(--topbar-height)+var(--workspace-header-height)+16px)] lg:max-h-[calc(100vh-var(--topbar-height)-var(--workspace-header-height)-25px)] lg:overflow-y-auto">
            <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">Details</h2>
            <TabsList aria-label="Job details" className="mb-3 h-8 w-full justify-start overflow-x-auto rounded-full bg-muted/30 p-0.5">
              <TabsTrigger className="h-7 rounded-full px-3 text-xs font-medium" value="summary">Summary</TabsTrigger>
              <TabsTrigger className="h-7 rounded-full px-3 text-xs font-medium" value="description">Job description</TabsTrigger>
            </TabsList>
            <TabsContent value="summary" className="mt-0 min-w-0">
              <JobField {...fields} field="title" icon={<Briefcase/>} label="Title"/>
              <JobField {...fields} field="department" icon={<Briefcase/>} label="Department"/>
              <JobField {...fields} field="branch" icon={<Building/>} label="Branch"/>
              <JobField {...fields} field="location" icon={<MapPin/>} label="Location"/>
              <JobField {...fields} field="capacity" icon={<Users/>} label="Filled"/>
              <Progress className="mt-3 h-1.5" aria-label="Positions filled" value={100*job.filled/job.capacity}/>
              <p className="mb-3 mt-1 text-xs text-muted-foreground">{job.capacity-job.filled} of {job.capacity} positions remaining</p>
              {job.created && <PropertyRow readOnly icon={<CalendarDays/>} label="Created" value={job.created.slice(0,10)}/>}
              {data.role==='owner' && <PropertyRow readOnly icon={<Globe/>} label="Publication" value={publication}/>}
              {data.portal && <PropertyRow readOnly icon={<Globe/>} label="Job slug" value={job.slug} copyValue={job.slug}/>}
            </TabsContent>
            <TabsContent value="description" className="mt-0 min-w-0">
              <JobField {...fields} field="description" icon={<Briefcase/>} label="Description"/>
            </TabsContent>
          </Tabs>
        </aside>
      </div>
    </div>
  </Tabs>
}