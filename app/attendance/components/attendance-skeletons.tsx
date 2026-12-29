import type { ReactNode } from 'react'
import { Skeleton } from '@/app/components/ui/skeleton'
import { CollectionTable } from '@/app/components/skeletons/collection-tables'
import { Pending } from '@/app/components/skeletons/collection-loading'
import { ToolbarShape } from '@/app/workspace-preview/ToolbarShape'
import { SectionCard, SectionCardContent, SectionCardFrameFooter } from '@/app/components/ui/section-card-frame'

type Props = { label: string }

function Loading({ label, children, className }: Props & { children: ReactNode; className?: string }) {
  return <div role="status" aria-label={label} aria-busy="true" className={className}>
    <span className="sr-only">{label}</span>
    <div aria-hidden="true" className="space-y-4 [&_.animate-pulse]:motion-reduce:animate-none">{children}</div>
  </div>
}

function Fields() {
  return <div className="grid gap-3 sm:grid-cols-2">
    {[0, 1].map(i => <div className="space-y-2" key={i}><Skeleton className="h-4 w-24"/><Skeleton className="h-10 w-full"/></div>)}
  </div>
}

function Card({children}: {children: ReactNode}) {
  return <SectionCard className="space-y-4 p-4"><Skeleton className="h-5 w-44 max-w-full"/>{children}</SectionCard>
}

function ActionPlaceholders() {
  return <SectionCardFrameFooter aria-hidden="true">
    <Skeleton className="h-9 w-28 rounded-full"/><Skeleton className="h-9 w-24 rounded-full"/>
  </SectionCardFrameFooter>
}

export function AttendancePolicySkeleton({ label }: Props) {
  return <Loading label={label}><SectionCardContent><Fields/></SectionCardContent><ActionPlaceholders/></Loading>
}

export function AttendanceSettingsSkeleton({ label }: Props) {
  return <Loading label={label}>
    <Card><Skeleton className="h-8 w-2/3"/><div className="flex items-center gap-4"><Skeleton className="size-20 shrink-0"/><Skeleton className="h-4 w-1/2"/></div></Card>
    <SectionCard><SectionCardContent className="pt-5"><Skeleton className="h-5 w-44 max-w-full"/><Skeleton className="h-4 w-2/3"/></SectionCardContent><ActionPlaceholders/></SectionCard>
    <SectionCard><SectionCardContent className="pt-5"><Skeleton className="h-5 w-44 max-w-full"/><Fields/></SectionCardContent><ActionPlaceholders/></SectionCard>
  </Loading>
}

function Rows() {
  return <div className="divide-y rounded-md border">{Array.from({length: 5}, (_, i) => <div key={i} className="flex justify-between gap-3 p-3"><Skeleton className="h-4 w-1/4"/><Skeleton className="h-4 w-1/3"/></div>)}</div>
}

export function AttendanceRowsSkeleton({label}: Props) {
  return <Loading label={label}><Rows/></Loading>
}

export function AttendanceCollectionSkeleton({label, view = 'records'}: Props & { view?: string }) {
  const count = view === 'records' ? 6 : 3
  return <Pending label={label}>
    <div className="bg-card">
      <ToolbarShape/>
      <div className="p-4 md:p-8">
        <CollectionTable minWidth="md:min-w-[680px] [&_td]:py-1.5" right={[count-1]}
          columnClasses={Array.from({length: count}, (_, i) => i > 0 && i !== count-1 ? 'hidden md:table-cell' : '')}
          cells={Array.from({length: count}, () => 'my-1 h-4 w-2/3')}/>
      </div>
    </div>
  </Pending>
}

export function TimesheetsSkeleton({label}: Props) {
  return <Loading label={label} className="p-4 lg:px-8"><Card><Fields/></Card><div className="grid gap-4 lg:grid-cols-2"><Card><Fields/></Card><Card><Fields/></Card></div><Card><Rows/></Card></Loading>
}
