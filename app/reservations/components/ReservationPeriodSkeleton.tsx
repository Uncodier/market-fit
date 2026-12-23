import { Skeleton } from "@/app/components/ui/skeleton"

export function ReservationPeriodSkeleton() {
  return <div aria-hidden="true" className="flex flex-wrap items-center gap-2 px-4 py-2 border-b">
    <Skeleton className="h-8 w-20" />
    <Skeleton className="h-8 w-64 max-w-full" />
    <Skeleton className="h-8 w-16" />
    <Skeleton className="h-4 w-96 max-w-full" />
  </div>
}