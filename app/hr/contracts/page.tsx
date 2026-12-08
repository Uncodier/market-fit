'use client'

import { emptyFromCount } from "@/lib/navigation/list-state"
import Link from 'next/link'
import { useDeferredValue, useRef, useState, type MouseEvent } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { TopBarListState, TopBarPrimaryActions } from '@/app/components/navigation/topbar-primary-actions'
import { EmptyCard } from '@/app/components/ui/empty-card'
import { FileText, Plus } from '@/app/components/ui/icons'
import { FilterContainer, FilterSection, MobileFiltersDrawer } from '@/app/components/ui/mobile-filters-drawer'
import { Pagination } from '@/app/components/ui/pagination'
import { SearchInput } from '@/app/components/ui/search-input'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { Tabs, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { detailViewHref } from '@/lib/navigation/detail-view-navigation'
import { payrollSettingsHref, type PayrollContext } from '@/app/payroll/access'
import { listContracts } from './actions'
import { useContractsAccess } from './access'
import { ContractForm } from './form'
import { demoContracts } from './demo'
import { contractsHref, contractPageSize, contractStatus, maxContractPage, type ContractStatusFilter } from './model'
import { ContractsTable, ContractsSkeleton } from './table'

export default function ContractsPage() {
  const { context, loading } = useContractsAccess()
  const { t } = useLocalization()
  if (loading) return <ContractsSkeleton />
  if (!context) return <p role="alert" className="p-6 text-sm">{t('workforce.employee.contractOwner')}</p>
  return <ContractsWorkspace key={`${context.site}:${context.actor}`} context={context} />
}

function ContractsWorkspace({ context }: { context: PayrollContext }) {
  const { t } = useLocalization()
  const c = (key: string) => t(`workforce.contracts.${key}`)
  const router = useRouter()
  const [filters, setFilters] = useState({ search: '', status: 'all' as ContractStatusFilter, page: 1 })
  const { search, status, page } = useDeferredValue(filters)
  const [creating, setCreating] = useState(false)
  const createTrigger = useRef<HTMLButtonElement>(null)
  const { site, actor, demo } = context
  const result = useSWR(demo ? null : ['hr-contracts', site, actor, search, status, page],
    () => listContracts({ site, actor }, { search, status, page }))
  const preview = demo ? demoContracts(demo).filter(row => (status === 'all' || row.status === status) &&
    [row.employee, row.contract_type].some(text => text.toLowerCase().includes(search.trim().toLowerCase()))) : null
  const rows = preview ?? result.data?.rows ?? []
  const currency = demo?.currency ?? result.data?.currency
  const count = preview?.length ?? result.data?.count ?? 0
  const canCreate = !demo && !result.error && !!currency
  function create(event: MouseEvent<HTMLButtonElement>) {
    createTrigger.current = event.currentTarget
    setCreating(true)
  }
  const tabs = <Tabs value={filters.status} onValueChange={status =>
    setFilters(current => ({ ...current, status: status as ContractStatusFilter, page: 1 }))}>
    <TabsList aria-label={c('status')} className="h-8 w-max rounded-full bg-muted/30 p-0.5">
      {(['all', ...contractStatus.options] as const).map(value => <TabsTrigger key={value} value={value}
        className="rounded-full px-3 py-1 text-xs">{c(value)}</TabsTrigger>)}
    </TabsList>
  </Tabs>

  function searchField(mobile: boolean) {
    return <SearchInput aria-label={c('search')} placeholder={c('search')} value={filters.search} alwaysExpanded={mobile}
      onChange={e => setFilters(current => ({ ...current, search: e.target.value.slice(0, 100), page: 1 }))}
      containerClassName={mobile ? 'w-full' : 'w-64'} />
  }

  return <div className="flex min-h-[calc(100vh-var(--topbar-height,64px))] flex-1 flex-col bg-muted/30">
    {canCreate && <TopBarListState empty={result.isLoading || result.error ? undefined : emptyFromCount(result.data?.count, !search && status === 'all')} />}
    {canCreate && <TopBarPrimaryActions>
      <Button type="button" size="sm" className="h-9 gap-2 rounded-full" aria-label={c('create')} title={c('create')} onClick={create}>
        <Plus className="size-4 shrink-0" aria-hidden /><span className="hidden sm:inline">{c('create')}</span>
      </Button>
    </TopBarPrimaryActions>}
    <StickyHeader>
      <div className="flex w-full items-center justify-between gap-2">
        <MobileFiltersDrawer triggerText={t('common.search')} tabs={tabs}>
          <FilterContainer>
            <FilterSection zone="search" mobileOnly>{searchField(true)}</FilterSection>
            <FilterSection zone="search" desktopOnly>{searchField(false)}</FilterSection>
          </FilterContainer>
        </MobileFiltersDrawer>
      </div>
    </StickyHeader>
    <div className="flex-1 space-y-4 p-4 md:p-6">
      {result.error ? <div role="alert" className="space-y-2 text-sm"><p>{c('loadError')}</p>
        <Button variant="outline" size="sm" onClick={() => void result.mutate()}>{t('common.retry')}</Button></div>
        : !demo && !result.data ? <ContractsSkeleton />
        : rows.length && currency ? <ContractsTable rows={rows} currency={currency}
          onOpen={id => router.push(detailViewHref(site, contractsHref, id, rows))} />
        : <EmptyCard icon={<FileText className="size-6" />} title={c(!currency ? 'configure' : search || status !== 'all' ? 'noResults' : 'empty')}
          description={c(!currency ? 'configureHint' : search || status !== 'all' ? 'noResultsHint' : 'emptyHint')}
          actionButton={!currency ? <Button asChild variant="outline"><Link href={payrollSettingsHref}>{c('payrollSettings')}</Link></Button> :
            canCreate && !search && status === 'all' ? <Button variant="outline" onClick={create}>{c('create')}</Button> : undefined} />}
      <Pagination currentPage={page} totalPages={Math.min(maxContractPage, Math.max(page, Math.ceil(count / contractPageSize)))}
        onPageChange={page => setFilters(current => ({ ...current, page }))} />
    </div>
    {creating && currency && !demo && !result.error && <ContractForm context={context} currency={currency} onClose={() => setCreating(false)}
      onCloseAutoFocus={event => {
        if (!createTrigger.current?.isConnected) return
        event.preventDefault()
        createTrigger.current.focus()
      }}
      onSaved={id => { setCreating(false); void result.mutate(); router.push(`${contractsHref}/${id}`) }} />}
  </div>
}