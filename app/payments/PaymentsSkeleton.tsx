import { Skeleton } from "@/app/components/ui/skeleton"

export function PaymentsSkeleton({ toolbar = false }: { toolbar?: boolean }) {
  return <div role="status" aria-busy="true" aria-label={toolbar ? "Loading balances" : "Loading payment history"}
    className="min-w-0 motion-reduce:[&_.animate-pulse]:animate-none">
    {toolbar && <div aria-hidden="true" className="flex h-[var(--workspace-header-height)] items-center border-b px-4 lg:px-8">
      <Skeleton className="h-8 w-80 max-w-full rounded-full" />
    </div>}
    <div aria-hidden="true" className={toolbar ? "bg-muted/20 p-4 pt-6 lg:p-8" : undefined}>
      <div className="mb-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map(i => <div key={i} className="space-y-3 rounded-xl border bg-card p-5">
          <Skeleton className="h-4 w-1/2" /><Skeleton className="h-8 w-3/4" />
        </div>)}
      </div>
      <div className="space-y-4 rounded-xl border bg-card p-5">
        <Skeleton className="h-5 w-40" /><Skeleton className="h-64 w-full" />
      </div>
    </div>
  </div>
}