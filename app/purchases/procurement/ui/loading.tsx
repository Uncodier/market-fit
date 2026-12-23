'use client'

import { procurementBody, procurementRoot } from './workspace-layout'
import { Skeleton } from '@/app/components/ui/skeleton'
import { ProcurementToolbarSkeleton } from './toolbar-skeleton'
import { useProcurementI18n } from '../i18n/use-procurement-i18n'

/** The shell owns the sidebar/TopBar; only full-screen fallbacks own a toolbar. */
export function ProcurementLoading({ compact = false }: { compact?: boolean }) {
  const { t } = useProcurementI18n()
  const content = (
    <div className="space-y-4 rounded-xl border bg-background p-6" aria-hidden="true">
      <Skeleton className="h-6 w-48" />
      {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-12 w-full" />)}
    </div>
  )
  return <div role="status" aria-label={t('procurement.common.loadingContent')} aria-busy="true" className={compact ? 'w-full space-y-4' : `${procurementRoot} bg-muted/30`}>
    {compact ? content : <>
      <ProcurementToolbarSkeleton />
      <div className={procurementBody}>{content}</div>
    </>}
  </div>
}
