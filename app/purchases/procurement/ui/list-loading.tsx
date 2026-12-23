'use client'

import { procurementBody, procurementRoot } from './workspace-layout'
import { Skeleton } from '@/app/components/ui/skeleton'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { ProcurementTableSkeleton } from '@/app/components/skeletons/collection-tables'
import { ProcurementToolbarSkeleton } from './toolbar-skeleton'
import { useProcurementI18n } from '../i18n/use-procurement-i18n'
import type { ReactNode } from 'react'

export function ProcurementListSkeleton({ columns = 4, board = false, stages = 5, minWidth }: {
  columns?: number; board?: boolean; stages?: number; minWidth?: string
}) {
  const { t } = useProcurementI18n()
  return <div role="status" aria-label={t('procurement.common.loadingRecords')} aria-busy="true">
    {board ? <div aria-hidden="true" className="flex gap-4 overflow-x-auto">
      {Array.from({ length: stages }, (_, index) => <section key={index} className="min-w-64 flex-1 rounded-xl bg-muted/60 p-3">
        <Skeleton className="mb-3 h-5 w-32 motion-reduce:animate-none" />
        <Skeleton className="h-28 w-full rounded-lg motion-reduce:animate-none" />
      </section>)}
    </div> : <ProcurementTableSkeleton columns={columns} minWidth={minWidth} />}
  </div>
}

export function ProcurementListLoading({ columns = 4, minWidth, children }: {
  columns?: number; minWidth?: string; children?: ReactNode
}) {
  const { t } = useProcurementI18n()
  return <div role="status" aria-label={t('procurement.common.loadingContent')} aria-busy="true" className={`${procurementRoot} bg-muted/30`}>
    <ProcurementToolbarSkeleton />
    <div className={procurementBody}>
      {children ?? <ProcurementListSkeleton columns={columns} minWidth={minWidth} />}
    </div>
  </div>
}

/** Detail screens have tabs/status, not list search/filter controls. */
export function DetailToolbarSkeleton() {
  return <StickyHeader><div aria-hidden="true" className="flex w-full min-w-0 flex-wrap items-center justify-between gap-3">
    <div className="flex min-w-0 max-w-full gap-2 overflow-hidden">
      {[0, 1, 2, 3].map(index => <Skeleton key={index} className="h-10 w-10 shrink-0 rounded-full motion-reduce:animate-none" />)}
    </div>
    <Skeleton className="h-7 w-28 rounded-full motion-reduce:animate-none" />
  </div></StickyHeader>
}
