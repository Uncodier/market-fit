import { Skeleton } from "@/app/components/ui/skeleton"
import { stickyHeaderBorderClassName } from "@/app/components/ui/sticky-header-styles"

export const ContentSkeleton = () => {
  return (
    <div role="status" aria-label="Loading content" className="flex h-[calc(100vh-var(--topbar-height,64px))] flex-col overflow-hidden">
      <div className={`flex h-[var(--workspace-header-height)] shrink-0 items-center gap-1 py-2 pl-5 pr-4 ${stickyHeaderBorderClassName}`}>
        <Skeleton className="h-9 w-24" />
        <Skeleton className="ml-auto h-8 w-8" />
      </div>
      <div className="flex-1 overflow-auto p-4">
        <Skeleton className="mx-auto mb-6 h-10 w-40" />
        <div className="space-y-4">
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      </div>
    </div>
  )
}