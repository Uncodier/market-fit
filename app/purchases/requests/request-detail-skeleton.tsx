'use client'

import { procurementBody, procurementRoot } from '../procurement/ui/workspace-layout'
import { Skeleton } from '@/app/components/ui/skeleton'
import { DetailToolbarSkeleton } from '../procurement/ui/list-loading'
import { useProcurementI18n } from '../procurement/i18n/use-procurement-i18n'

import { PurchaseDocumentSkeleton } from './PurchaseDocumentSkeleton'
export { PurchaseDocumentSkeleton }

export function RequestDetailSkeleton() {
  const { t } = useProcurementI18n()
  return <div role="status" aria-label={t('procurement.common.loadingContent')} aria-busy="true" className={`${procurementRoot} bg-muted/30`}>
    <DetailToolbarSkeleton />
    <div className={procurementBody}>
      <div className="mx-auto grid w-full max-w-[1240px] min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,800px)_minmax(320px,1fr)]">
        <PurchaseDocumentSkeleton />
        <aside aria-hidden="true" className="min-w-0 space-y-4"><Skeleton className="h-9 w-full rounded-full" />{[0, 1, 2].map(index => <Skeleton key={index} className="h-24 w-full rounded-xl" />)}</aside>
      </div>
    </div>
  </div>
}
