import type { ReactNode } from 'react'
import { Skeleton } from '@/app/components/ui/skeleton'

export function Pending({ label, children }: { label: string; children: ReactNode }) {
  return <div role="status" aria-busy="true" aria-label={label} className="min-w-0 motion-reduce:[&_.animate-pulse]:animate-none">
    <div aria-hidden="true">{children}</div>
  </div>
}

export function BoardShape({ applications = false, compact = false }: { applications?: boolean; compact?: boolean }) {
  return <div className={`flex items-start gap-4 overflow-hidden pb-4 ${applications ? '' : 'px-4 md:px-8'}`}>
    {[3, 2, 3, 1].map((count, column) => <div key={column}
      className={`shrink-0 overflow-hidden rounded-lg border bg-muted/30 ${applications ? 'w-72 max-w-[82vw]' : 'w-80 max-w-[85vw]'}`}>
      <div className="flex h-12 items-center justify-between border-b bg-background px-3">
        <Skeleton className="h-4 w-24"/><Skeleton className="size-5 rounded-full"/>
      </div>
      <div className="space-y-2 p-2">
        {Array.from({ length: count }, (_, i) => <div key={i} className="space-y-3 rounded-lg border bg-card p-4">
          <Skeleton className={i % 2 ? 'h-4 w-2/3' : 'h-4 w-5/6'}/>
          <Skeleton className="h-4 w-1/2"/>
          {!compact && <Skeleton className="h-4 w-1/3"/>}
          {applications && <Skeleton className="h-3 w-2/3"/>}
        </div>)}
      </div>
    </div>)}
  </div>
}