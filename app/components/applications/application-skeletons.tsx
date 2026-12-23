import { Skeleton } from "@/app/components/ui/skeleton"
import type { ViewType } from "@/app/components/view-selector"

export function ApplicationExplorerSkeleton({ database = false }: { database?: boolean }) {
  return <div role="status" aria-label="Loading" aria-busy="true" className="flex h-[calc(100dvh-var(--topbar-height,64px))] min-w-0 gap-4 overflow-hidden p-4 motion-reduce:[&_.animate-pulse]:animate-none">
    {database && <div className="hidden w-64 space-y-4 md:block">
      <Skeleton className="h-9 w-full" />
      {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-4 w-3/4" />)}
    </div>}
    <Skeleton className="h-full min-w-0 flex-1" />
  </div>
}

export function DatabaseListSkeleton({ viewMode }: { viewMode: ViewType }) {
  return (
    <div className={viewMode === "table" ? "space-y-4" : "grid gap-4 md:grid-cols-2"}>
      <Skeleton className="h-[120px] w-full rounded-lg" />
      <Skeleton className="h-[120px] w-full rounded-lg" />
    </div>
  )
}

export function RepositoryListSkeleton({ viewMode }: { viewMode: ViewType }) {
  return <div className={viewMode === "table" ? "space-y-4" : "grid gap-4 md:grid-cols-2"}>
    {[0, 1, 2].map(index => <Skeleton key={index} className="h-[120px] w-full rounded-lg" />)}
  </div>
}
