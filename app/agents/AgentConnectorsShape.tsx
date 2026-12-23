import type { ReactNode } from 'react'
import { Skeleton } from '@/app/components/ui/skeleton'

export function AgentConnectorRows() {
  return <div className="space-y-6">
    <div className="flex flex-wrap justify-between gap-3">
      <div className="min-w-0 space-y-2"><Skeleton className="h-7 w-28" /><Skeleton className="h-5 w-64 max-w-full" /></div>
      <Skeleton className="h-9 w-32 rounded-full" />
    </div>
    {[0, 1, 2].map(row => <div key={row} className="flex min-h-[72px] items-center gap-3 rounded-xl border px-4">
      <Skeleton className="size-8 shrink-0" />
      <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-5 w-40 max-w-full" /><Skeleton className="h-4 w-24 max-w-full" /></div>
      <Skeleton className="size-4 shrink-0" />
    </div>)}
  </div>
}

export function AgentConnectorsShape({ children }: { children?: ReactNode }) {
  return <div className="mx-auto w-full min-w-0 max-w-[880px] space-y-6 px-4 py-8 pb-16 md:px-16">
    <Skeleton aria-hidden="true" className="h-9 w-28 rounded-full motion-reduce:animate-none" />
    {children ?? <AgentConnectorRows />}
  </div>
}
