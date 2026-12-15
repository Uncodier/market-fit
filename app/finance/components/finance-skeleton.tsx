import { Skeleton } from '@/app/components/ui/skeleton'

export function FinanceSkeleton({toolbar=false}: {toolbar?:boolean}) {
  return <div role="status" aria-label="Loading finance report" aria-busy="true" className="min-w-0 space-y-6 motion-reduce:[&_.animate-pulse]:animate-none">
    {toolbar && <div aria-hidden="true" className="flex h-[var(--workspace-header-height)] items-center justify-between gap-4 border-b px-4 md:px-8"><Skeleton className="h-9 w-2/5"/><Skeleton className="h-9 w-24"/></div>}
    <div aria-hidden="true" className={toolbar?'space-y-6 p-4 md:px-8':'space-y-6'}>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">{[0,1,2].map(i=><div key={i} className="space-y-3 rounded-xl border bg-card p-4"><Skeleton className="h-4 w-2/3"/><Skeleton className="h-7 w-1/2"/></div>)}</div>
      <div className="space-y-3 rounded-xl border bg-card p-4"><Skeleton className="h-6 w-1/3"/>{[0,1,2,3].map(i=><div key={i} className="flex justify-between gap-3 border-t py-2"><Skeleton className="h-4 w-2/5"/><Skeleton className="h-4 w-16"/></div>)}</div>
    </div>
  </div>
}
