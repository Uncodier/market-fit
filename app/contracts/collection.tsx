'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { TopBarListState, TopBarPrimaryActions } from '@/app/components/navigation/topbar-primary-actions'
import { Button } from '@/app/components/ui/button'
import { EmptyState } from '@/app/components/ui/empty-state'
import { FileText, Plus, Sparkles } from '@/app/components/ui/icons'
import { ViewSelector } from '@/app/components/view-selector'
import { detailViewHref } from '@/lib/navigation/detail-view-navigation'
import { emptyFromCount } from '@/lib/navigation/list-state'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { MobileFiltersDrawer, FilterContainer, FilterSection } from '@/app/components/ui/mobile-filters-drawer'
import { SearchInput } from '@/app/components/ui/search-input'
import { SortDropdown } from '@/app/components/ui/sort-dropdown'
import { Pagination } from '@/app/components/ui/pagination'
import { Tabs, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/app/components/ui/table'
import { DocumentListHead, DocumentListRow, EntityCell, StatusDot, MoneyCell, documentListShellClassName } from '@/app/components/documents/document-list'
import { CollectionGroupingBoard } from '@/app/components/ui/collection-grouping-board'
import { groupCollection } from '@/lib/collections/grouping'
import { listContracts } from './actions'
import { demoContracts, demoPage } from './demo'
import { Read } from './workspace'
import { ContractsSkeleton } from './skeletons'
import { Overview } from './overview'
import { amount, filtersSchema, queues, pageSize, displayStatus, type Filters, type ContractList, type ContractRow, type Source } from './model'

const initial: Filters = { page:1, status:'all', q:'', sort:'updated_at' }
const statuses = Object.entries(queues)

function Results({ rows, board, site }: { rows: ContractRow[]; board:boolean; site:string }) {
  const router = useRouter()
  const open = (id:string, ordered:ContractRow[]) => router.push(detailViewHref(site, '/contracts', id, ordered))
  if (board) return <CollectionGroupingBoard groups={groupCollection(rows, {
    value:'status', label:'Status', getValue:displayStatus,
  })} getKey={row => row.id} renderCard={(row,ordered) =>
    <NavigationLink href={`/contracts/${row.id}`} onNavigate={e => { e.preventDefault(); open(row.id, ordered) }}
      className="block space-y-2 rounded-md border bg-card p-4 text-sm hover:bg-muted">
      <h2 className="break-words font-medium">{row.title}</h2><p className="text-muted-foreground">{row.customer}</p>
      <p>{amount(row.terms)}</p>{row.renewal && <p>Renewal notice · {row.renewal}</p>}
    </NavigationLink>}/>
  return <div className={documentListShellClassName('mx-4 md:mx-8')}>
    <Table className="min-w-[760px]">
      <TableHeader><TableRow>{['Agreement','Status','Commercial terms','Renewal notice','Updated'].map(label =>
        <DocumentListHead key={label}>{label}</DocumentListHead>)}</TableRow></TableHeader>
      <TableBody>{rows.map(row => <DocumentListRow key={row.id} onClick={() => open(row.id, rows)}>
        <TableCell><NavigationLink href={`/contracts/${row.id}`} onClick={e => e.stopPropagation()}
          onNavigate={e => { e.preventDefault(); open(row.id, rows) }}>
          <EntityCell name={row.title} secondary={row.customer} secondaryMono={false}/>
        </NavigationLink></TableCell>
        <TableCell><StatusDot label={displayStatus(row)} status={row.status === 'signed' ? 'completed' : row.status === 'draft' ? 'draft' : 'pending'}/>
          {row.progress && <span className="text-xs text-muted-foreground">{row.progress.signed}/{row.progress.required} · Activation: {row.progress.activation}</span>}</TableCell>
        <TableCell><MoneyCell amountLabel={amount(row.terms)}/></TableCell>
        <TableCell>{row.renewal || '—'}</TableCell><TableCell>{row.updated_at.slice(0,10)}</TableCell>
      </DocumentListRow>)}</TableBody>
    </Table>
  </div>
}

export function ContractsCollection({ source }: { source:Source }) {
  const access=useScreenAccess()
  const params = useSearchParams()
  const parsed = filtersSchema.safeParse({ ...initial, ...Object.fromEntries(['status','q','sort'].flatMap(key =>
    params?.has(key) ? [[key,params.get(key)]] : [])), page:Number(params?.get('page') || 1) })
  const filters = parsed.success ? parsed.data : initial
  const board = params?.get('view') === 'board'
  const [ask,setAsk] = useState(false)
  function update(change: Partial<Filters>, showBoard = board) {
    const next = { ...filters, page:1, ...change }
    const url = new URL(window.location.href)
    for (const [key,value] of Object.entries(next)) url.searchParams.set(key,String(value))
    url.searchParams.set('view',showBoard ? 'board' : 'table')
    window.history.replaceState(null,'',url)
  }
  const controls = <>
    <SortDropdown sortBy={filters.sort} setSortBy={sort => update({sort})}/>
    <ViewSelector currentView={board ? 'kanban' : 'table'} onViewChange={view => update({page:filters.page}, view==='kanban')}/>
  </>
  const actions = <>
    {(source.demo || (access.canAccessNavKey('contractTemplates') && !access.blockedScreens?.includes('contractTemplates'))) && <Button size="sm" variant="outline" asChild>
      <NavigationLink href="/contracts/templates"><FileText className="mr-2 size-4"/>Templates</NavigationLink>
    </Button>}
    {source.demo && <Button size="sm" variant="ghost" onClick={() => setAsk(!ask)} aria-expanded={ask}>
      <Sparkles className="mr-1.5 size-4"/>Preview Ask
    </Button>}
  </>
  const search = { placeholder:'Search agreements or customers', 'aria-label':'Search contracts', maxLength:120,
    value:filters.q, onSearch:(q:string) => update({q}) }
  const filtered = filters.q || filters.status !== 'all' || filters.page !== 1
  return <>
    <h1 className="sr-only">Contracts</h1>
    {!source.demo && <TopBarPrimaryActions>
      <Button size="sm" className="h-9 gap-2" asChild>
        <NavigationLink href="/contracts/new" aria-label="New contract" title="New contract">
          <Plus className="size-4 shrink-0" aria-hidden/><span className="hidden sm:inline">New contract</span>
        </NavigationLink>
      </Button>
    </TopBarPrimaryActions>}
    <StickyHeader>
      <div className="flex w-full min-w-0 items-center gap-2 md:py-2">
        <MobileFiltersDrawer triggerText="Search and filters" controls={controls} actions={actions}>
          <FilterContainer>
            <FilterSection zone="search" mobileOnly><SearchInput {...search} alwaysExpanded containerClassName="w-full"/></FilterSection>
            <FilterSection zone="tabs" title="Status" className="md:min-w-0">
              <Tabs value={filters.status} onValueChange={status => update({status:status as Filters['status']})}>
                <TabsList aria-label="Contract status" className="h-auto w-full flex-wrap justify-start gap-2 rounded-none bg-transparent p-0 md:h-8 md:flex-nowrap md:gap-0 md:overflow-x-auto md:rounded-full md:bg-muted/30 md:p-0.5">
                  {statuses.map(([key,label]) => <TabsTrigger key={key} value={key}
                    className="rounded-full px-3 max-md:border max-md:data-[state=active]:bg-foreground max-md:data-[state=active]:text-background md:py-1 md:text-xs">{label}</TabsTrigger>)}
                </TabsList>
              </Tabs>
            </FilterSection>
            <FilterSection zone="search" desktopOnly><SearchInput {...search}/></FilterSection>
          </FilterContainer>
        </MobileFiltersDrawer>
      </div>
    </StickyHeader>
    {!source.demo && <Overview scope={source}/>}
    {source.demo && ask && <p className="px-8 py-3 text-sm">Suggested Ask · “Which agreements are due for renewal?” · Preview only, not sent.</p>}
    <Read<ContractList> key={JSON.stringify(filters)} fallback={<ContractsSkeleton board={board}/>} load={async () => {
      if (!source.demo) return listContracts(source,filters)
      const rows = await demoContracts(source.site)
      return rows.length ? { data:demoPage(rows,filters) } : { error:'Sample contracts unavailable.' }
    }}>{({rows,count}) => <>
      {!source.demo && <TopBarListState empty={emptyFromCount(count, !filtered)}/>}
      {rows.length ? <div className="space-y-4 py-4">
        <Results rows={rows} board={board} site={source.site}/>
        <p className="px-8 text-sm text-muted-foreground">Showing {rows.length} of {count} agreements{board ? ' · Grouped by status on this page' : ''}</p>
        <Pagination currentPage={filters.page} totalPages={Math.ceil(count/pageSize)} onPageChange={page => update({page})}/>
      </div> : <EmptyState className="flex-1" variant="fancy" icon={<FileText/>} title={filtered ? 'No matching contracts' : 'No contracts yet'}
        description={filtered ? 'Change the search or status to see other agreements.' : 'Prepare an agreement or start from an accepted sales quotation.'}
        action={filtered ? <Button variant="outline" onClick={() => update(initial)}>Clear filters</Button> : undefined}/>}
    </>}</Read>
  </>
}