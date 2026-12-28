'use client'

import { ProgressiveStatusBar } from '@/app/components/ui/progressive-status-bar'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import type { Application, Save } from './model'

type Stage=Application['stage']
const path:Stage[]=['Applied','Screening','Interview','Offer','Hired']
const styles:Record<Stage,string>={
  Applied:'bg-blue-500',Screening:'bg-yellow-500',Interview:'bg-indigo-500',Offer:'bg-purple-500',
  Hired:'bg-emerald-500',Rejected:'bg-red-500',Declined:'bg-red-500',Withdrawn:'bg-muted',Talent:'bg-blue-500',
}

type Props={
  views:string[];active:string;onView:(view:string)=>void;row:Application;save:Save
  busy:boolean;canApply:boolean;canOffer:boolean;canProgress:boolean;schedule:()=>void
}

export function CandidateToolbar({views,active,onView,row,save,busy,canApply,canOffer,canProgress,schedule}:Props) {
  const {stage,id,version}=row
  const enabled:Stage[]=[]
  if (canApply && stage==='Applied') enabled.push('Screening')
  if (canProgress && ['Applied','Screening','Interview'].includes(stage)) {
    if (canApply) enabled.push('Interview')
    if (canOffer) enabled.push('Offer')
  }
  if (canOffer && stage==='Offer' && row.offer?.state==='Accepted') enabled.push('Hired')
  function select(next:Stage) {
    if (!enabled.includes(next)) return
    if (next==='Screening') void save({action:'stage',stage:next,id,version})
    else if (next==='Interview') schedule()
    else onView('Offers')
  }
  return <StickyHeader>
    <div className="flex w-full min-w-0 items-center justify-between gap-4">
      <ResponsiveTabsList tabs={views.map(value=>({value,label:value}))} activeTab={active} onTabChange={onView}
        aria-label="Candidate views" className="w-auto flex-1 max-w-full" containerClassName="min-w-0 flex-1"/>
      <div role="group" aria-label="Application stage" className="flex max-w-[55%] shrink-0 items-center overflow-x-auto">
        <ProgressiveStatusBar current={stage} forwardPath={stage==='Talent'?['Talent']:path}
          outcomes={path.includes(stage) || stage==='Talent'?[]:[stage]} failureOutcomes={['Rejected','Declined']}
          styles={styles} labels={value=>value} disabled={busy || !enabled.length}
          disabledStatuses={path.filter(value=>!enabled.includes(value))} onChange={select}/>
      </div>
    </div>
  </StickyHeader>
}