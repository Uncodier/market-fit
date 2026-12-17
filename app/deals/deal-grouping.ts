import { DEAL_STAGES, type Deal } from './types'
import { groupCollection, type GroupingField, type GroupMove } from '@/lib/collections/grouping'

export function dealGroupingFields(t: (key: string) => string, company?: GroupMove<Deal>): GroupingField<Deal>[] {
  return [
    { value: 'company', label: t('deals.table.company'), move: company, getValue: deal => deal.companies?.name || deal.company?.name },
    { value: 'currency', label: t('currency'), getValue: deal => deal.currency },
    { value: 'status', label: t('common.status'), getValue: deal => ({ open: t('deals.tabs.openTitle'), won: t('deals.tabs.wonTitle'), lost: t('deals.tabs.lostTitle') })[deal.status] },
    { value: 'industry', label: t('industry'), getValue: deal => deal.company?.industry },
  ]
}

export function dealGroups(deals: Deal[], field: GroupingField<Deal> | undefined, missingLabel: string) {
  if (field) return groupCollection(deals, field, missingLabel)
  return DEAL_STAGES.map(stage => ({ key: stage.id, label: stage.name, rows: deals.filter(deal => deal.stage === stage.id) }))
}

export function dealTablePage(deals: Deal[], grouped: boolean, field: GroupingField<Deal> | undefined, missing: string, page: number, size: number) {
  const start = (page - 1) * size
  const headers = new Map<string, string>()
  const groups = grouped ? dealGroups(deals, field, missing) : []
  const ordered = grouped ? groups.flatMap(group => group.rows) : deals
  let offset = 0
  for (const group of groups) {
    const firstOnPage = Math.max(0, start - offset)
    if (offset < start + size && firstOnPage < group.rows.length) headers.set(group.rows[firstOnPage].id, group.label)
    offset += group.rows.length
  }
  return { ordered, headers, rows: ordered.slice(start, start + size) }
}