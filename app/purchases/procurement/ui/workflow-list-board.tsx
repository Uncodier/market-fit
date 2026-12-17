import { DetailViewLink } from '@/app/components/navigation/DetailViewLink'
import { EntityCell } from '@/app/components/documents/document-list'
import { GroupableBoard } from '@/app/components/ui/collection-grouping-board'
import type { GroupingField } from '@/lib/collections/grouping'
import { useProcurementI18n } from '../i18n/use-procurement-i18n'

type WorkflowDocument = { id: string; title: string; status: string; currency: string; net_amount_minor: number }

/** Status transitions belong to the detail form. This board only arranges the current result page. */
export function WorkflowListBoard<T extends WorkflowDocument>({ rows, stages, siteId, kind, fields = [] }: {
  rows: T[]; stages: string[]; siteId: string; kind: 'request' | 'tender'; fields?: GroupingField<T>[]
}) {
  const { t, valueLabel, formatMoney, formatNumber } = useProcurementI18n()
  const candidates: GroupingField<T>[] = [
    { value: 'currency', label: t('procurement.workflow.common.currency'), getValue: row => row.currency }, ...fields,
  ]
  const columns = stages.map(stage => ({ stage, items: rows.filter(row => row.status === stage) }))
  const nativeOrder = columns.flatMap(column => column.items)
  const href = (row: T) => `/purchases/${kind}s/${row.id}`
  const card = (row: T, ordered: T[]) => <DetailViewLink key={row.id} href={href(row)} siteId={siteId} paths={() => ordered.map(href)}
    className="block rounded-lg border bg-card p-4 shadow-sm"><EntityCell name={row.title} />
    <p className="mt-3 text-sm text-muted-foreground">{formatMoney(row.net_amount_minor, row.currency)}</p>
  </DetailViewLink>
  return <>
    <p className="text-xs text-muted-foreground">{t(`procurement.workflow.${kind}.boardDescription`)}</p>
    <GroupableBoard rows={rows} fields={candidates} defaultLabel={t('procurement.workflow.common.status')} getKey={row => row.id} renderCard={card}>
      <div className="flex gap-4 overflow-x-auto">{columns.map(({ stage, items }) =>
        <section key={stage} className="min-w-64 flex-1 rounded-xl bg-muted/60 p-3">
          <h2 className="mb-3 flex justify-between text-sm font-medium">{valueLabel(stage)}<span>{formatNumber(items.length)}</span></h2>
          <div className="space-y-3">{items.map(row => card(row, nativeOrder))}</div>
        </section>)}
      </div>
    </GroupableBoard>
  </>
}