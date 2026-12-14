'use client'

import { useState, type ReactNode } from 'react'
import { TopBarListState, TopBarPrimaryActions } from '@/app/components/navigation/topbar-primary-actions'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { FilterContainer, FilterSection, MobileFiltersDrawer } from '@/app/components/ui/mobile-filters-drawer'
import { Button } from '@/app/components/ui/button'
import { Card } from '@/app/components/ui/card'
import { EmptyState } from '@/app/components/ui/empty-state'
import { CanvasLayers, LayoutGrid, PlusCircle, TableRows } from '@/app/components/ui/icons'
import { ListToolbar } from '@/app/components/ui/list-toolbar'
import { SearchInput } from '@/app/components/ui/search-input'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { LayoutViewSelector } from '@/app/components/view-selector'
import { cn } from '@/lib/utils'
import { CanvasLibraryItems, libraryGrid, type CanvasLibraryItemProps } from './CanvasLibraryItems'

type Status = 'active' | 'archived'
type Layout = 'grid' | 'list'
type Props = CanvasLibraryItemProps & {
  wrapResults?: (results: ReactNode) => ReactNode
  query: string
  onQueryChange: (query: string) => void
  status: Status
  onStatusChange: (status: Status) => void
  pick?: boolean
  loading?: boolean
  error?: string
  onRetry?: () => void
  onFirstPage?: () => void
  onNextPage?: () => void
}

function Loading({ mode }: { mode: Layout | 'pick' }) {
  const grid = mode === 'grid'
  return <div role="status" aria-label="Loading canvases" className={grid ? libraryGrid : 'space-y-2'}>
    {Array.from({ length: grid ? 8 : 3 }, (_, i) => grid ? <Card key={i} className="overflow-hidden rounded-xl">
      <Skeleton className="aspect-video rounded-none" /><div className="space-y-2 p-4"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /></div>
    </Card> : <Skeleton key={i} className="h-16 rounded-xl" />)}
  </div>
}

function Results({ mode, ...props }: Props & { mode: Layout | 'pick' }) {
  if (props.loading) return <Loading mode={mode} />
  if (props.error) return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/30 bg-card p-5 text-sm">{props.error}
    {props.onRetry && <Button variant="outline" size="sm" onClick={props.onRetry}>Retry</Button>}
  </div>
  const searching = !!props.query.trim(), archived = props.status === 'archived'
  return <>
    {props.items.length ? <CanvasLibraryItems {...props} mode={mode} /> : (
      <EmptyState variant="fancy" icon={<CanvasLayers />} className={cn('rounded-xl border border-dashed bg-card', mode !== 'pick' && 'flex-1')}
        title={searching ? 'No matching canvases' : props.onFirstPage ? 'No canvases on this page' : archived ? 'No archived canvases' : 'No canvases yet'}
        description={searching ? 'Try another title.' : props.onFirstPage ? 'Return to the first page to see more compositions.' : archived
          ? 'Archived compositions stay in this library so you can find and restore them later.'
          : 'Canvas is where you combine media, text, and timed layers into reusable compositions.'}
        action={searching && <Button variant="outline" size="sm" onClick={() => props.onQueryChange('')}>Reset search</Button>} />
    )}
    {(props.onFirstPage || props.onNextPage) && <nav aria-label="Canvas collection pages" className="mt-4 flex justify-end gap-2">
      {props.onFirstPage && <Button variant="outline" onClick={props.onFirstPage}>First page</Button>}
      {props.onNextPage && <Button variant="outline" onClick={props.onNextPage}>Next page</Button>}
    </nav>}
  </>
}

export function CanvasLibraryView(props: Props) {
  const [view, setView] = useState<Layout>('grid')
  const search = (expanded: boolean) => <SearchInput aria-label="Search canvases" placeholder="Search by title…" value={props.query} maxLength={200}
    onSearch={props.onQueryChange} alwaysExpanded={expanded} containerClassName={expanded ? 'w-full' : 'w-64'} />
  const create = props.canCreate && <Button type="button" size="sm" onClick={() => props.onAction({ kind: 'new' })} data-permission="insert"
    aria-label="New Canvas" title="New Canvas" className="gap-2"><PlusCircle size={16} aria-hidden /><span>New Canvas</span></Button>

  if (props.pick) return <div className="space-y-4"><ListToolbar search={search(true)} actions={create} /><Results {...props} mode="pick" /></div>

  const results = <TabsContent value={props.status} className="m-0 flex flex-1 flex-col p-4 sm:p-8"><Results {...props} mode={view} /></TabsContent>
  return <section aria-label="Canvas library" className="workspace-collection flex min-w-0 flex-col bg-background">
    <TopBarPrimaryActions>{create}</TopBarPrimaryActions>
    <TopBarListState empty={props.loading || props.error || props.query || props.status !== 'active' || props.onFirstPage ? undefined : props.items.length === 0} />
    <Tabs className="flex flex-1 flex-col" value={props.status} onValueChange={value => props.onStatusChange(value === 'archived' ? 'archived' : 'active')}>
      <StickyHeader>
        <div className="flex w-full min-w-0 items-center justify-between gap-4 py-3">
          <MobileFiltersDrawer triggerText="Search and filters">
            <FilterContainer>
              <FilterSection zone="search" mobileOnly>{search(true)}</FilterSection>
              <FilterSection zone="tabs" title="Status"><TabsList className="h-8 rounded-full p-0.5" aria-label="Canvas collection">
                <TabsTrigger className="rounded-full px-3 py-1 text-xs" value="active">Active</TabsTrigger>
                <TabsTrigger className="rounded-full px-3 py-1 text-xs" value="archived">Archived</TabsTrigger>
              </TabsList></FilterSection>
              <FilterSection zone="search" desktopOnly>{search(false)}</FilterSection>
            </FilterContainer>
          </MobileFiltersDrawer>
          <LayoutViewSelector currentView={view} onViewChange={setView} options={[
            { value: 'grid', label: 'Grid view', icon: LayoutGrid }, { value: 'list', label: 'List view', icon: TableRows },
          ]} />
        </div>
      </StickyHeader>
      {props.wrapResults ? props.wrapResults(results) : results}
    </Tabs>
  </section>
}