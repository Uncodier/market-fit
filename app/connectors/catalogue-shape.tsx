import { Card, CardContent, CardHeader } from "@/app/components/ui/card"
import { Skeleton } from "@/app/components/ui/skeleton"
import { stickyHeaderBorderClassName } from "@/app/components/ui/sticky-header-styles"

export const connectorGridClassName = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-4"
export const connectorCatalogueBodyClassName = "mx-auto max-w-[1500px] px-4 py-8 lg:px-8"

function CatalogueToolbarSkeleton() {
  return <div className={`flex min-h-[var(--workspace-header-height)] items-center gap-2 px-4 sm:gap-3 lg:px-8 ${stickyHeaderBorderClassName}`}>
    <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
    <Skeleton className="h-8 w-40 rounded-full" />
    <Skeleton className="ml-auto h-10 w-10 shrink-0 rounded-full" />
  </div>
}

export function ConnectorDomainRowsSkeleton() {
  return <div aria-hidden="true" className="space-y-0.5">
    {["w-24", "w-20", "w-28", "w-16", "w-24", "w-20"].map((width, index) =>
      <div key={index} className="grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-[10.8px] py-[7.2px] md:min-h-8">
        <Skeleton className="h-4 w-4" />
        <Skeleton className={`h-3 ${width}`} />
        <Skeleton className="h-3 w-6 rounded-full" />
      </div>)}
  </div>
}

function CatalogueCardsSkeleton() {
  return <div className="space-y-4">
    <Skeleton className="h-5 w-32" />
    <div className={connectorGridClassName}>
      {Array.from({ length: 6 }, (_, index) => <Card key={index} className={index >= 3 ? "hidden md:block" : undefined}>
        <CardHeader>
          <Skeleton className="mb-3 h-12 w-12 rounded-xl" />
          <Skeleton className="h-5 w-32 max-w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-5 w-20 rounded-full" />
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4 w-full" />
        </CardContent>
      </Card>)}
    </div>
  </div>
}

export function ConnectorCatalogueShape({ fullPage = false }: { fullPage?: boolean }) {
  return <>
    {fullPage ? <div className="flex">
      <div className="hidden w-[319px] max-w-[38%] shrink-0 border-r p-1 pt-6 xl:block">
        <Skeleton className="mb-2 ml-[10.8px] h-3 w-16" />
        <ConnectorDomainRowsSkeleton />
      </div>
      <div className="min-w-0 flex-1">
        <CatalogueToolbarSkeleton />
        <div className={connectorCatalogueBodyClassName}><CatalogueCardsSkeleton /></div>
      </div>
    </div> : <CatalogueCardsSkeleton />}
  </>
}
