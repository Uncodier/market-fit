import { Skeleton } from "@/app/components/ui/skeleton"

export function CheckInSkeleton() {
  return (
    <div className="flex-1 p-4 md:p-8 max-w-3xl mx-auto w-full flex flex-col gap-8">
      <div className="bg-card rounded-2xl border shadow-sm p-6 overflow-hidden">
        <div className="flex items-center gap-3 mb-6">
          <Skeleton className="w-10 h-10 rounded-full shrink-0" />
          <div className="space-y-2">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-64" />
          </div>
        </div>
        <Skeleton className="w-full h-[300px] rounded-xl" />
      </div>

      <div className="bg-card rounded-2xl border shadow-sm p-6">
        <div className="flex items-center gap-3 mb-6">
          <Skeleton className="w-10 h-10 rounded-full shrink-0" />
          <div className="space-y-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-48" />
          </div>
        </div>
        <div className="flex gap-3">
          <Skeleton className="flex-1 h-10" />
          <Skeleton className="w-24 h-10" />
        </div>
      </div>
    </div>
  )
}
