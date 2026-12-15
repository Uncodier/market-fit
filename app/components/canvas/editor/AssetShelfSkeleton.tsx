import { Skeleton } from '@/app/components/ui/skeleton'
import { ShelfGrid } from './ShelfTiles'

export function AssetShelfSkeleton() {
  return <div role="status" aria-label="Loading assets">
    <span className="sr-only">Loading assets…</span>
    <div aria-hidden="true">
      <ShelfGrid>{Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="overflow-hidden rounded-lg border bg-card">
          <Skeleton className="aspect-video w-full rounded-none motion-reduce:animate-none" />
          <div className="space-y-1 px-2 py-1.5">
            <Skeleton className="h-3 w-3/4 motion-reduce:animate-none" />
            <Skeleton className="h-2 w-1/2 motion-reduce:animate-none" />
          </div>
        </div>
      ))}</ShelfGrid>
    </div>
  </div>
}