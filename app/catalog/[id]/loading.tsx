import { CrmDetailBody } from "@/app/components/skeletons/crm-detail-body"
import { Skeleton } from "@/app/components/ui/skeleton"
import { StickyHeader } from "@/app/components/ui/sticky-header"

export default function CatalogDetailLoading() {
  return (
    <div role="status" aria-label="Loading catalog item" aria-busy="true" className="min-w-0 flex-1">
      <StickyHeader>
        <div className="flex w-full items-center justify-between gap-4">
          <Skeleton className="h-9 w-full max-w-xl rounded-full" />
          <Skeleton className="h-9 w-20 shrink-0 rounded-full" />
        </div>
      </StickyHeader>
      <CrmDetailBody>
        <div className="space-y-6">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-8 w-2/3 rounded-full" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      </CrmDetailBody>
    </div>
  )
}