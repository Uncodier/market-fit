import { BoardShape, Pending } from '@/app/components/skeletons/collection-loading'
import { CollectionTable } from '@/app/components/skeletons/collection-tables'
import { CrmDetailBody } from '@/app/components/skeletons/crm-detail-body'
import { Skeleton } from '@/app/components/ui/skeleton'
import { ToolbarShape } from '@/app/workspace-preview/ToolbarShape'
import type { Section } from './destinations'

export function MetricsShape({ analytics }: { analytics: boolean }) {
  return <div aria-hidden="true" className="grid grid-cols-2 gap-3 motion-reduce:[&_.animate-pulse]:animate-none lg:grid-cols-4">
    {Array.from({ length: analytics ? 8 : 4 }, (_, i) => <div key={i} className="space-y-3 rounded-xl border bg-background p-4 shadow-sm">
      <Skeleton className="h-4 w-24 max-w-full"/><Skeleton className="h-7 w-10"/>
    </div>)}
  </div>
}

function InterviewCalendar() {
  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
    <div className="rounded-xl border bg-background">
      <div className="flex items-center justify-between p-3"><Skeleton className="h-5 w-32"/><Skeleton className="h-8 w-20"/></div>
      <div className="grid grid-cols-7">{Array.from({ length: 35 }, (_, i) =>
        <div key={i} className="h-16 border-t p-2"><Skeleton className="size-4 max-w-full"/></div>)}</div>
    </div>
    <Skeleton className="h-40 rounded-xl"/>
  </div>
}

function Results({ section, board, calendar }: { section: Section; board?: boolean; calendar?: boolean }) {
  if (section === 'Analytics') return <Skeleton className="h-72 rounded-xl"/>
  if (section === 'Interviews' && calendar) return <InterviewCalendar/>
  if (board && (section === 'Jobs' || section === 'Applications')) return <BoardShape applications={section === 'Applications'}/>
  const columns = { Overview: 4, Jobs: 5, Candidates: 5, Applications: 4, Interviews: 6, Offers: 7 }
  const identity = <div className="flex items-center gap-3">
    {section !== 'Jobs' && <Skeleton className="size-9 shrink-0 rounded-full"/>}
    <div className="space-y-2"><Skeleton className="h-4 w-24"/><Skeleton className="h-3 w-16"/></div>
  </div>
  return <div className="space-y-3">
    {section === 'Interviews' && <Skeleton className="h-5 w-52 max-w-full"/>}
    <CollectionTable minWidth="min-w-[42rem] table-auto" cells={[
      identity, 'h-4 w-28', 'h-4 w-16', 'h-4 w-20', 'h-4 w-16', 'h-4 w-20', 'h-4 w-14',
    ].slice(0, columns[section])}/>
  </div>
}

type Props = { section?: Section; opening?: boolean; resultsOnly?: boolean; board?: boolean; calendar?: boolean }

export function RecruitmentSkeleton({ section = 'Overview', opening, resultsOnly, board = section === 'Applications', calendar }: Props) {
  const overview = section === 'Overview'
  const content = <div className="space-y-4">
    {!resultsOnly && (overview || section === 'Analytics') && <MetricsShape analytics={!overview}/>}
    {!resultsOnly && section !== 'Analytics' && <Skeleton className="h-6 w-44 max-w-full"/>}
    <Results {...{ section, board, calendar }}/>
  </div>
  return <Pending label="Loading recruitment">
    {resultsOnly ? content : <>
      <ToolbarShape/>
      {opening ? <CrmDetailBody>{content}</CrmDetailBody> : <div className="space-y-4 bg-muted/30 p-4 md:p-8">
        {overview && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {[0,1,2,3,4].map(i => <div key={i} className="flex items-center gap-2 rounded-xl border bg-background p-2 md:gap-3 md:p-3">
            <Skeleton className="size-8 shrink-0 rounded-lg md:size-10"/><Skeleton className="h-4 w-20"/>
          </div>)}
        </div>}
        {content}
      </div>}
    </>}
  </Pending>
}

export function ActivityShape() {
  return <div className="ml-1 space-y-4 border-l pl-4">
    {['w-40','w-28','w-48'].map(width => <div key={width} className="relative">
      <Skeleton className="absolute -left-5 top-1 size-2 rounded-full"/><Skeleton className={`h-4 max-w-full ${width}`}/>
    </div>)}
  </div>
}

export function CandidateSkeleton() {
  return <Pending label="Loading candidate"><ToolbarShape/><CrmDetailBody>
    <div className="space-y-4"><Skeleton className="h-6 w-40"/><Skeleton className="h-16 w-full"/><ActivityShape/></div>
  </CrmDetailBody></Pending>
}

export function PendingReviewSkeleton({ rowsOnly = false }: { rowsOnly?: boolean }) {
  return <Pending label="Loading pending reviews">
    <div className={rowsOnly ? undefined : 'mx-auto max-w-4xl space-y-5 p-6'}>
      {!rowsOnly && <><Skeleton className="h-7 w-72 max-w-full"/><Skeleton className="h-10 w-full"/></>}
      <div className="divide-y">{[0,1,2,3].map(i => <div key={i} className="flex items-center justify-between gap-3 py-4">
        <div className="min-w-0 space-y-2"><Skeleton className="h-5 w-32 max-w-full"/><Skeleton className="h-4 w-72 max-w-full"/></div>
        <Skeleton className="h-10 w-28"/>
      </div>)}</div>
    </div>
  </Pending>
}