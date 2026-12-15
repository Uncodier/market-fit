'use client'

import { Skeleton } from '@/app/components/ui/skeleton'
import { ClockCard, useClockText } from './clock-presentation'

type Shape = 'form' | 'rows' | 'scan'

export function ClockSkeleton({ shape = 'form', label }: { shape?: Shape; label: string }) {
  return <div role="status" aria-busy="true" aria-label={label} className="min-w-0">
    <div aria-hidden="true" className="grid gap-3 motion-reduce:[&_.animate-pulse]:animate-none">
      {shape === 'rows' ? <div className="divide-y rounded-md border">{[0,1,2].map(row => <div key={row} className="flex items-center justify-between gap-3 p-3">
        <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-4 w-1/3"/><Skeleton className="h-3 w-2/3"/></div><Skeleton className="h-6 w-14"/>
      </div>)}</div> : <>
        <Skeleton className="h-4 w-2/5"/><Skeleton className={shape==='scan'?'h-14 w-full':'h-10 w-full'}/>
        <Skeleton className={shape==='scan'?'h-9 w-36 max-w-full':'h-3 w-3/5'}/>
      </>}
    </div>
  </div>
}

export function ClockPageSkeleton({ view = 'clock' }: { view?: 'clock'|'live'|'payslips' }) {
  const { text } = useClockText()
  return <ClockCard titleKey={view==='payslips'?'slipsTitle':view==='live'?'liveTitle':'title'}>
    <ClockSkeleton label={text('loading')} shape={view==='payslips'?'rows':view==='live'?'scan':'form'} />
  </ClockCard>
}
