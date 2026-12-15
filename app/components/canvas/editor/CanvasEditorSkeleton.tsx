import { Skeleton } from '@/app/components/ui/skeleton'
import { AssetShelfSkeleton } from './AssetShelfSkeleton'
import styles from './editor-layout.module.css'

export function CanvasEditorSkeleton() {
  return <div role="status" aria-label="Loading Canvas editor" aria-busy="true" data-fit className={`${styles.studio} motion-reduce:[&_.animate-pulse]:animate-none`}>
    <div aria-hidden="true" className={styles.editingArea}>
      <div className={styles.container}>
        <div className={styles.workspace}>
          <div className={styles.shelf}>
            <Skeleton className="my-2 h-7 w-32" />
            <div className={styles.shelfContents} data-open="false"><AssetShelfSkeleton /></div>
          </div>
          <div className={styles.viewerPane}>
            <div className="flex items-center justify-between gap-3 border-b pb-2">
              <Skeleton className="h-6 w-20" /><Skeleton className="h-6 w-28" /><Skeleton className="size-6" />
            </div>
            <div className="grid min-h-0 flex-1 place-items-center overflow-hidden bg-muted/30">
              <Skeleton className="aspect-video max-h-full w-3/4" />
            </div>
            <Skeleton className="mx-auto h-6 w-24" />
          </div>
        </div>
      </div>
      <div className={`${styles.timeline} space-y-2`}>
        <Skeleton className="h-5 w-28" /><Skeleton className="h-2 w-full" /><Skeleton className="h-8 w-2/3" />
      </div>
    </div>
  </div>
}