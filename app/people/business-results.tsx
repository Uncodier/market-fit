import { useState } from 'react'
import Link from 'next/link'
import { apiClient } from '@/app/services/api-client-service'
import { Button } from '@/app/components/ui/button'
import { Card } from '@/app/components/ui/card'
import { Search, ChevronLeft } from '@/app/components/ui/icons'
import { EmptyState } from '@/app/components/ui/empty-state'
import { Pagination } from '@/app/components/ui/pagination'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'
import { ToolbarSelectionCount } from '@/app/components/ui/toolbar-selection-count'
import { FinderFrame } from './finder-frame'
import { usePeopleResultGroups } from './use-people-result-groups'
import { PeopleResultsTable } from './people-results-table'
import { DEFAULT_PAGE_SIZE } from './finder-request-types'
import { BusinessLinks } from './business-links'
import { lookupEmployer } from './business-employees'
import { useBusinessCopy } from './business-copy'
import type { Business } from './business'
import type { PeopleWorkspace } from './use-people-workspace'

type Props = { workspace: PeopleWorkspace }

function LeadAction({ workspace, place }: Props & { place: Business }) {
  const copy = useBusinessCopy()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const { leads, setLeads, result } = workspace.business
  const id = leads.get(place.id)
  if (id) return <Link className="text-sm font-medium underline" href={`/leads/${id}`}>{copy.view}</Link>

  const save = async () => {
    const siteId = workspace.currentSite?.id
    const canSend = workspace.captureResultScope()
    if (!siteId || pending || !canSend()) return
    setPending(true)
    setError('')
    try {
      // Company autocomplete is optional. Direct leads never require a paid person search.
      const employer = await lookupEmployer(place, siteId).catch(() => undefined)
      if (!canSend()) return
      const response = await apiClient.post<{ leadId: string }>('/api/finder/businesses', {
        action: 'lead', site_id: siteId, placeId: place.id,
        ...(employer ? { organizationName: employer.name.slice(0, 160) }
          : { label: [result?.filters.query, result?.filters.location].filter(Boolean).join(' · ').slice(0, 140) }),
      }, { includeAuth: true, canSend })
      const leadId = response.data?.leadId
      if (!response.success || !leadId) throw new Error(response.error?.message || copy.leadError)
      if (canSend()) setLeads(previous => new Map(previous).set(place.id, leadId))
    } catch (cause) {
      if (canSend()) setError(cause instanceof Error ? cause.message : copy.leadError)
    } finally { setPending(false) }
  }
  return <div>
    <Button size="sm" variant="outline" onClick={save} disabled={pending} title={copy.reference}>
      {pending ? '…' : copy.lead}
    </Button>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>
}

function BusinessTable({ workspace }: Props) {
  const copy = useBusinessCopy()
  const { business } = workspace
  const { result } = business
  if (!result) return null
  return <Card className="overflow-hidden">
    <p className="px-6 py-3 border-b text-sm text-muted-foreground">{copy.credits}</p>
    {!result.businesses.length && <p role="status" className="px-6 py-4 text-sm">{copy.noNew}</p>}
    <Table className={result.filters.routing ? 'min-w-[1450px]' : 'min-w-[1280px]'}>
      <TableHeader><TableRow>
        <TableHead className="w-[240px]">{copy.business}</TableHead>
        <TableHead className="w-[284px]">{copy.actions}</TableHead>
        <TableHead className="w-[164px]">{copy.phone}</TableHead>
        <TableHead className="w-[180px]">{copy.website}</TableHead>
        <TableHead className="w-[132px]">{copy.rating}</TableHead>
        {result.filters.routing && <TableHead className="w-[170px]">{copy.route}</TableHead>}
        <TableHead>{copy.address}</TableHead>
      </TableRow></TableHeader>
      <TableBody>{result.businesses.map(place => <TableRow key={place.id}>
        <TableCell className="break-words">
          <div className="font-medium">{place.name}</div>
          <div className="text-xs text-muted-foreground">{[place.category, place.price].filter(Boolean).join(' · ')}</div>
          <div className="text-xs">{[place.openingSoon ? copy.soon : place.openNow == null ? null : place.openNow ? copy.open : copy.closed,
            place.serviceArea && copy.service].filter(Boolean).join(' · ')}</div>
          <BusinessLinks business={place} />
        </TableCell>
        <TableCell><div className="flex flex-wrap items-center gap-2">
          <LeadAction workspace={workspace} place={place} />
          <Button size="sm" variant="secondary" onClick={() => business.review(place)}>{copy.add}</Button>
        </div></TableCell>
        <TableCell>{place.phone ? <a href={`tel:${place.phone}`}>{place.phone}</a> : '—'}</TableCell>
        <TableCell className="truncate">{place.website ? <a href={place.website} target="_blank" rel="noopener noreferrer"
          className="hover:underline">{new URL(place.website).hostname}</a> : '—'}</TableCell>
        <TableCell>{place.rating ? `★ ${place.rating} (${place.reviews ?? 0})` : '—'}</TableCell>
        {result.filters.routing && <TableCell>{place.route ? <a href={place.route.url} target="_blank" rel="noopener noreferrer">
          {place.route.distance.toFixed(1)} km · {place.route.minutes} min</a> : '—'}</TableCell>}
        <TableCell>{place.address || '—'}{place.postalCode && <div className="mt-1 text-xs font-medium">{place.postalCode}</div>}</TableCell>
      </TableRow>)}</TableBody>
    </Table>
    <div className="flex items-center justify-between px-4 py-3 border-t text-sm">
      {copy.page} {result.history.length}
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={result.history.length <= 1} onClick={() => business.search('previous')}>{copy.previous}</Button>
        <Button size="sm" variant="outline" disabled={!result.next.length} onClick={() => business.search('next')}>{copy.next}</Button>
      </div>
    </div>
  </Card>
}

function EmployeeReview({ workspace, place }: Props & { place: Business }) {
  const copy = useBusinessCopy()
  const { employees, review, error } = workspace.business
  const groups = usePeopleResultGroups({ searchResults: employees?.rows ?? [], setExpandedGroups: workspace.setExpandedGroups })
  return <Card>
    <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b">
      <div><strong>{place.name}</strong><p className="text-sm text-muted-foreground">{place.address}</p>
        <BusinessLinks business={place} /></div>
      <LeadAction workspace={workspace} place={place} />
    </div>
    {error ? <div role="alert" className="flex items-center gap-3 p-4">{error}
      <Button variant="outline" onClick={() => review(place)}>{copy.retry}</Button></div>
      : !employees?.rows.length ? <p role="status" className="p-4">{employees ? copy.none : copy.unresolved}</p>
        : <>
          <p className="px-4 pt-4 text-sm text-muted-foreground">{copy.review}</p>
          <PeopleResultsTable workspace={{ ...workspace, ...groups, addedPersonIds: new Set(), error: null }} />
        </>}
    {employees && employees.total > DEFAULT_PAGE_SIZE && <div className="p-3 border-t">
      <Pagination currentPage={employees.page} totalPages={Math.ceil(employees.total / DEFAULT_PAGE_SIZE)}
        onPageChange={page => review(place, page)} />
    </div>}
  </Card>
}

export function BusinessResults({ workspace }: Props) {
  const copy = useBusinessCopy()
  const { business, selectedPersonIds, selectionLists } = workspace
  const { employer, result, loading, error } = business
  const disabled = !selectedPersonIds.length || loading || selectionLists.pending
  const empty = !loading && !employer && !error && !result?.businesses.length && !result?.next.length && (result?.history.length ?? 0) < 2
  return <FinderFrame workspace={workspace} toolbar={
    <div className="flex min-w-max items-center gap-2" data-toolbar-icon-actions="off">
      <Button variant="ghost" size="sm" className={employer ? '' : 'md:!hidden'}
        onClick={() => employer ? business.review() : workspace.setShowResultsOnMobile(false)}>
        <ChevronLeft className="h-4 w-4" />{copy.back}
      </Button>
      {employer && <>
        <span className="hidden md:block font-medium text-sm mr-auto">{copy.people}</span>
        {!!selectedPersonIds.length && <ToolbarSelectionCount>{selectedPersonIds.length} {copy.selected}</ToolbarSelectionCount>}
        <Button size="sm" variant="secondary" disabled={disabled} onClick={() => selectionLists.open('add')}>{copy.add}</Button>
        <Button size="sm" variant="secondary" disabled={disabled} onClick={() => selectionLists.open('create')}>{copy.create}</Button>
      </>}
    </div>
  }>
    <div className="flex-1 min-w-0 overflow-y-auto pt-[var(--workspace-header-height)] bg-muted/30">
      {empty ? <EmptyState variant="fancy" icon={<Search />} title={result ? copy.empty : copy.discover}
        description={copy.help} className="min-h-full" /> : <div className="p-3 md:p-8 space-y-4">
        {loading ? <p role="status">{copy.loading}</p> : employer ? <EmployeeReview workspace={workspace} place={employer} /> : <>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <BusinessTable workspace={workspace} />
        </>}
      </div>}
    </div>
  </FinderFrame>
}