import { Skeleton } from "@/app/components/ui/skeleton"
import { stickyHeaderBorderClassName } from "@/app/components/ui/sticky-header-styles"

export const RecordDetailSkeleton = () => {
  return (
    <div className="flex h-[calc(100vh-var(--topbar-height))] min-h-0 bg-background">
      {/* Left side: Main Content / Form */}
      <div className="flex-1 flex flex-col min-w-0 bg-muted/10 relative">
        {/* Formatting Toolbar Skeleton */}
        <div className={`pl-[20px] pr-4 py-2 flex items-center h-[var(--workspace-header-height)] bg-background gap-2 overflow-x-auto ${stickyHeaderBorderClassName}`}>
          <Skeleton className="h-9 w-24 rounded-md" />
          <div className="w-px h-6 bg-border mx-1" />
          <div className="flex items-center gap-1">
            <Skeleton className="h-8 w-8 rounded-md" />
            <Skeleton className="h-8 w-8 rounded-md" />
            <Skeleton className="h-8 w-16 rounded-md" />
            <Skeleton className="h-8 w-8 rounded-md" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <div className="p-4 md:p-8 max-w-4xl mx-auto h-full space-y-8">
            <div className="space-y-4">
              <Skeleton className="h-12 w-3/4 mb-4" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-full" />
              </div>
            </div>
            
            <div className="space-y-6 mt-12">
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-10 w-full" />
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-10 w-full" />
                </div>
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-10 w-full" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-24 w-full" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
