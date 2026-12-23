import Link from 'next/link'
import { Button } from '@/app/components/ui/button'
import { Card } from '@/app/components/ui/card'
import { Checkbox } from '@/app/components/ui/checkbox'
import { Search, ChevronLeft } from '@/app/components/ui/icons'
import { EmptyState } from '@/app/components/ui/empty-state'
import { Pagination } from '@/app/components/ui/pagination'
import { Skeleton } from '@/app/components/ui/skeleton'
import { ToolbarSelectionCount } from '@/app/components/ui/toolbar-selection-count'
import { FinderFrame } from './finder-frame'
import { usePeopleResultGroups } from './use-people-result-groups'
import { PeopleResultsTable } from './people-results-table'
import { BusinessLinks } from './business-links'
import { BusinessAvatar, BusinessBulkActions, BusinessTable } from './business-table'
import { useBusinessCopy } from './business-copy'
import { FinderLeadStatus } from './finder-lead-status'
import type { PeopleWorkspace } from './use-people-workspace'

type Props = { workspace: PeopleWorkspace }

function TableSkeleton() {
  const copy = useBusinessCopy()
  return <Card className="flex min-h-0 flex-col overflow-hidden" role="status" aria-label={copy.loading}>
    <div className="shrink-0 border-b p-4"><Skeleton className="h-4 w-3/4" /></div>
    <div className="min-h-0 divide-y overflow-hidden" aria-hidden="true">
      {Array.from({ length: 10 }, (_, index) => <div key={index} className="flex min-w-[1080px] items-center gap-6 p-4">
        <Skeleton className="h-4 w-4" /><Skeleton className="h-9 w-9 rounded-lg" />
        <div className="w-44 space-y-2">
          <Skeleton className={index % 2 ? 'h-4 w-32' : 'h-4 w-40'} /><Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="h-4 w-32" /><Skeleton className="h-4 w-40" />
        <Skeleton className="h-4 w-24" /><Skeleton className="h-4 flex-1" />
      </div>)}
    </div>
    <div className="flex shrink-0 items-center justify-between border-t px-4 py-3">
      <Skeleton className="h-4 w-16" /><Skeleton className="h-8 w-36" />
    </div>
  </Card>
}

function EmployeeReview({ workspace }: Props) {
  const copy = useBusinessCopy()
  const { employees, reviewing, review, error, lead, saveLeads } = workspace.business
  const groups = usePeopleResultGroups({ searchResults: employees?.rows ?? [], setExpandedGroups: workspace.setExpandedGroups })
  if (!reviewing) return null
  const { places } = reviewing
  const place = places.length === 1 ? places[0] : undefined
  const leadId = place && lead.leads.get(place.id)
  const ids = [...new Set(groups.groupedResults.map(group => group.personId))]
  return <Card className="flex min-h-0 flex-col overflow-hidden">
    <div className="flex max-h-40 shrink-0 flex-wrap items-center justify-between gap-3 overflow-auto border-b p-4">
      {place ? <>
        <div className="flex min-w-0 items-center gap-3">
          <BusinessAvatar name={place.name} />
          <div className="min-w-0 break-words"><strong>{place.name}</strong><p className="text-sm text-muted-foreground">{place.address}</p>
            <BusinessLinks business={place} />
            <FinderLeadStatus summary={workspace.business.summaries.rows?.get(place.id)} /></div>
        </div>
        {leadId ? <Link className="text-sm font-medium underline" href={`/leads/${leadId}`}>{copy.view}</Link>
          : <Button size="sm" variant="outline" title={copy.reference} disabled={lead.saving} onClick={() => saveLeads([place])}>
            {lead.saving ? copy.saving : copy.lead}
          </Button>}
        {lead.errors.has(place.id) && <p role="alert" className="text-xs text-destructive">{lead.errors.get(place.id)}</p>}
      </> : <strong className="break-words">{places.map(row => row.name).join(' · ')}</strong>}
      {!!employees?.skipped.length && <p role="status" className="w-full text-sm">{copy.skipped}: {employees.skipped.join(', ')}</p>}
    </div>
    {error ? <div role="alert" className="flex items-center gap-3 p-4">{error}
      <Button variant="outline" onClick={() => review(reviewing)}>{copy.retry}</Button></div>
      : !employees?.rows.length ? <p role="status" className="p-4">{employees ? copy.none : copy.unresolved}</p>
        : <>
          <div className="flex shrink-0 items-center gap-3 px-4 py-3 text-sm text-muted-foreground">
            <Checkbox aria-label={copy.selectPeople} checked={workspace.selectedPersonIds.length === ids.length ||
              (workspace.selectedPersonIds.length ? 'indeterminate' : false)}
              onCheckedChange={checked => workspace.setSelectedPersonIds(checked ? ids : [])} />
            {copy.review}
          </div>
          <PeopleResultsTable workspace={{ ...workspace, ...groups, error: null }} />
        </>}
    {employees && employees.pages > 1 && <div className="shrink-0 overflow-x-auto border-t p-3">
      <Pagination currentPage={employees.page} totalPages={employees.pages} disabled={lead.saving || workspace.isEnriching}
        onPageChange={page => review(reviewing, page)} />
    </div>}
  </Card>
}

export function BusinessResults({ workspace }: Props) {
  const copy = useBusinessCopy()
  const { business, selectedPersonIds, selectionLists, isEnriching } = workspace
  const { reviewing, result, loading, error } = business
  const disabled = !selectedPersonIds.length || loading || selectionLists.pending || isEnriching
  const empty = !loading && !reviewing && !error && !result?.businesses.length && !result?.next.length && (result?.history.length ?? 0) < 2
  return <FinderFrame workspace={workspace} toolbar={
    <div className="flex min-w-max items-center gap-2" data-toolbar-icon-actions="off">
      <Button variant="ghost" size="sm" className={reviewing ? '' : 'md:!hidden'}
        onClick={() => reviewing ? business.review() : workspace.setShowResultsOnMobile(false)}>
        <ChevronLeft className="h-4 w-4" />{copy.back}
      </Button>
      {reviewing ? <>
        <span className="mr-auto hidden text-sm font-medium md:block">{copy.people}</span>
        {!!selectedPersonIds.length && <ToolbarSelectionCount>{selectedPersonIds.length} {copy.selected}</ToolbarSelectionCount>}
        <Button size="sm" variant={reviewing.intent === 'list' ? 'default' : 'secondary'} disabled={disabled} onClick={() => selectionLists.open('add')}>{copy.add}</Button>
        <Button size="sm" variant="secondary" disabled={disabled} onClick={() => selectionLists.open('create')}>{copy.create}</Button>
        {reviewing.intent === 'find' && <Button size="sm" disabled={disabled} onClick={workspace.openEnrichConfirmation}>{copy.enrich}</Button>}
      </> : <BusinessBulkActions business={business} />}
    </div>
  }>
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-muted/30 pt-[var(--workspace-header-height)]">
      {empty ? <EmptyState variant="fancy" icon={<Search />} title={result ? copy.empty : copy.discover}
        description={copy.help} className="min-h-full" /> : <div className="flex min-h-[420px] flex-1 flex-col gap-4 p-3 md:p-8">
        {loading ? <TableSkeleton /> : reviewing ? <EmployeeReview workspace={workspace} /> : <>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <BusinessTable business={business} />
        </>}
      </div>}
    </div>
  </FinderFrame>
}