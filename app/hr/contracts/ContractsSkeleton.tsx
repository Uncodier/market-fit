import { Skeleton } from "@/app/components/ui/skeleton"

export function ContractsSkeleton() {
  return <div className="space-y-2 p-4" role="status" aria-busy="true">
    {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-12 w-full" />)}
  </div>
}
