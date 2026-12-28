'use client'

import { Activity, Briefcase, Building, CalendarDays, ClipboardList, Mail, MapPin, Shield, User } from '@/app/components/ui/icons'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { PropertyRow } from '@/app/leads/components/PropertyRow'
import { openingName, Status } from './collections'
import type { CandidateWorkspace } from './model'

export function CandidateDetails({data,canApply,canViewJob}:{data:CandidateWorkspace;canApply:boolean;canViewJob:boolean}) {
  const row=data.rows[0]
  const job=canViewJob && data.jobs.find(j=>j.id===row.job)
  const consent=row.consent?'Future contact permitted':row.stage==='Talent'?'Contact withdrawn':'This application only'
  return <aside aria-label="Candidate details" className="w-full shrink-0 pt-5 lg:w-[340px] lg:border-l lg:border-border/50 lg:pl-8 xl:w-[380px]">
    <div id="candidate-details-aside" tabIndex={-1}
      className="scroll-mt-24 lg:sticky lg:top-[calc(var(--topbar-height)+var(--workspace-header-height)+16px)] lg:max-h-[calc(100vh-var(--topbar-height)-var(--workspace-header-height)-25px)] lg:overflow-y-auto">
      <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">Details</h2>
      <Tabs defaultValue="info" className="w-full min-w-0">
        {job && <TabsList aria-label="Candidate details" className="mb-3 h-8 w-full justify-start overflow-x-auto rounded-full bg-muted/30 p-0.5">
          <TabsTrigger className="h-7 rounded-full px-3 text-xs font-medium" value="info">Info</TabsTrigger>
          <TabsTrigger className="h-7 rounded-full px-3 text-xs font-medium" value="opening">Opening</TabsTrigger>
        </TabsList>}
        <TabsContent value="info" className="mt-0 min-w-0">
          <PropertyRow readOnly multiline icon={<User/>} label="Name" value={row.name}/>
          {row.email && <PropertyRow readOnly multiline icon={<Mail/>} label="Email" value={row.email} copyValue={row.email}/>}
          <PropertyRow readOnly multiline icon={<Shield/>} label="Contact" value={consent}/>
          <PropertyRow readOnly icon={<Activity/>} label="Stage" value={<Status label={row.stage}/>}/>
          <PropertyRow readOnly multiline icon={<Briefcase/>} label="Opening" value={openingName(row,data)}/>
          <PropertyRow readOnly icon={<CalendarDays/>} label="Submitted" value={row.created.slice(0,10)}/>
          {canApply && <PropertyRow readOnly icon={<ClipboardList/>} label="Applications" value={data.submissions.filter(s=>s.job).length}/>}
        </TabsContent>
        {job && <TabsContent value="opening" className="mt-0 min-w-0">
          <PropertyRow readOnly multiline icon={<Briefcase/>} label="Title" value={job.title}/>
          <PropertyRow readOnly multiline icon={<Building/>} label="Department" value={job.department}/>
          <PropertyRow readOnly multiline icon={<MapPin/>} label="Location" value={job.location}/>
          <PropertyRow readOnly icon={<Activity/>} label="Status" value={<Status label={job.state}/>}/>
        </TabsContent>}
      </Tabs>
    </div>
  </aside>
}