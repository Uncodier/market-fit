import { Skeleton } from "@/app/components/ui/skeleton"
import { Card } from "@/app/components/ui/card"

export const libraryGrid = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4'

export function CanvasLibrarySkeleton({ mode }: { mode: 'grid' | 'list' | 'pick' }) {
  const grid = mode === 'grid'
  return <div role="status" aria-label="Loading canvases" className={grid ? libraryGrid : 'space-y-2'}>
    {Array.from({ length: grid ? 8 : 3 }, (_, i) => grid ? <Card key={i} className="overflow-hidden rounded-xl">
      <Skeleton className="aspect-video rounded-none" /><div className="space-y-2 p-4"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /></div>
    </Card> : <Skeleton key={i} className="h-16 rounded-xl" />)}
  </div>
}
