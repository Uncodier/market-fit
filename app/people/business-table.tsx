import Link from 'next/link'
import { Avatar, AvatarFallback } from '@/app/components/ui/avatar'
import { Button } from '@/app/components/ui/button'
import { Card } from '@/app/components/ui/card'
import { Checkbox } from '@/app/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/app/components/ui/dropdown-menu'
import { ClipboardList, MoreHorizontal, Plus, Users } from '@/app/components/ui/icons'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'
import { ToolbarSelectionCount } from '@/app/components/ui/toolbar-selection-count'
import type { Business } from './business'
import { useBusinessCopy } from './business-copy'
import { BusinessLinks } from './business-links'
import { FinderLeadStatus, LeadStatusWarning } from './finder-lead-status'
import type { PeopleWorkspace } from './use-people-workspace'

type Props = { business: PeopleWorkspace['business'] }

export function BusinessAvatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()
  return <Avatar className="h-9 w-9 rounded-lg border border-primary/10" aria-hidden="true">
    <AvatarFallback className="rounded-lg bg-primary/10 text-xs font-semibold text-primary">{initials || '?'}</AvatarFallback>
  </Avatar>
}

function RowActions({ business, place }: Props & { place: Business }) {
  const copy = useBusinessCopy()
  const leadId = business.lead.leads.get(place.id)
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="ghost" size="icon" className="h-8 w-8" disabled={business.lead.saving}
        aria-label={`${copy.actions}: ${place.name}`}><MoreHorizontal size={18} /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-44">
      <DropdownMenuItem onSelect={() => void business.review({ places: [place], intent: 'find' })}>
        <Users className="mr-2 h-4 w-4" />{copy.find}
      </DropdownMenuItem>
      {leadId ? <DropdownMenuItem asChild><Link href={`/leads/${leadId}`}>{copy.view}</Link></DropdownMenuItem>
        : <DropdownMenuItem title={copy.reference} onSelect={() => void business.saveLeads([place])}>
          <Plus className="mr-2 h-4 w-4" />{copy.lead}
        </DropdownMenuItem>}
      <DropdownMenuItem onSelect={() => void business.review({ places: [place], intent: 'list' })}>
        <ClipboardList className="mr-2 h-4 w-4" />{copy.add}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}

export function BusinessBulkActions({ business }: Props) {
  const copy = useBusinessCopy()
  const { selected, setSelection, lead, saveLeads, review } = business
  if (!selected.length || business.loading) return null
  const unsaved = selected.filter(place => !lead.leads.has(place.id))
  return <>
    <ToolbarSelectionCount>{selected.length} {copy.selected}</ToolbarSelectionCount>
    <Button size="sm" variant="secondary" disabled={lead.saving} onClick={() => review({ places: selected, intent: 'find' })}>
      <Users className="mr-2 h-4 w-4" />{copy.find}
    </Button>
    <Button size="sm" variant="secondary" title={copy.reference} disabled={lead.saving || !unsaved.length}
      onClick={() => saveLeads(unsaved)}><Plus className="mr-2 h-4 w-4" />{lead.saving ? copy.saving : unsaved.length === 1 ? copy.lead : copy.leads}</Button>
    <Button size="sm" variant="secondary" disabled={lead.saving} onClick={() => review({ places: selected, intent: 'list' })}>
      <ClipboardList className="mr-2 h-4 w-4" />{copy.add}
    </Button>
    <Button size="sm" variant="ghost" disabled={lead.saving} onClick={() => setSelection([])}>{copy.clearSelection}</Button>
  </>
}

export function BusinessTable({ business }: Props) {
  const copy = useBusinessCopy()
  const { result, selection, setSelection, lead } = business
  if (!result) return null
  const { businesses, history, next, filters } = result
  return <Card className="flex min-h-0 flex-col overflow-hidden">
    <p className="shrink-0 border-b px-4 py-3 text-sm text-muted-foreground" role="status">{lead.saving ? copy.saving : copy.credits}</p>
    {business.summaries.failed && <LeadStatusWarning retry={business.summaries.retry} />}
    {!businesses.length ? <p role="status" className="px-6 py-4 text-sm">{copy.noNew}</p> :
      <div className="min-h-0 overflow-auto" role="region" aria-label={copy.businessTab} tabIndex={0}>
        <Table scrollable={false} className={filters.routing ? 'min-w-[1310px]' : 'min-w-[1140px]'}>
          <TableHeader className="sticky top-0 z-10 bg-card"><TableRow>
            <TableHead className="w-11"><Checkbox aria-label={copy.selectAll} disabled={lead.saving}
              checked={selection.length === businesses.length || (selection.length ? 'indeterminate' : false)}
              onCheckedChange={value => setSelection(value ? businesses.map(row => row.id) : [])} /></TableHead>
            <TableHead className="w-[276px]">{copy.business}</TableHead>
            <TableHead className="w-[164px]">{copy.phone}</TableHead>
            <TableHead className="w-[180px]">{copy.website}</TableHead>
            <TableHead className="w-[132px]">{copy.rating}</TableHead>
            {filters.routing && <TableHead className="w-[170px]">{copy.route}</TableHead>}
            <TableHead>{copy.address}</TableHead>
            <TableHead className="sticky right-0 w-14 bg-card"><span className="sr-only">{copy.actions}</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{businesses.map(place => {
            const checked = selection.includes(place.id)
            const leadId = lead.leads.get(place.id)
            return <TableRow key={place.id} data-state={checked ? 'selected' : undefined}>
              <TableCell><Checkbox checked={checked} disabled={lead.saving} aria-label={`${copy.select} ${place.name}`}
                onCheckedChange={value => setSelection(previous => value ? [...previous, place.id] : previous.filter(id => id !== place.id))} /></TableCell>
              <TableCell><div className="flex items-start gap-3">
                <BusinessAvatar name={place.name} />
                <div className="min-w-0 break-words">
                  <div className="font-medium">{place.name}</div>
                  <div className="text-xs text-muted-foreground">{[place.category, place.price].filter(Boolean).join(' · ')}</div>
                  <div className="text-xs">{[place.openingSoon ? copy.soon : place.openNow == null ? null : place.openNow ? copy.open : copy.closed,
                    place.serviceArea && copy.service].filter(Boolean).join(' · ')}</div>
                  <BusinessLinks business={place} />
                  <FinderLeadStatus summary={business.summaries.rows?.get(place.id)} />
                  {leadId && <Link className="text-xs font-medium underline" href={`/leads/${leadId}`}>{copy.view}</Link>}
                  {lead.errors.has(place.id) && <p role="alert" className="text-xs text-destructive">{lead.errors.get(place.id)}</p>}
                </div>
              </div></TableCell>
              <TableCell>{place.phone ? <a href={`tel:${place.phone}`}>{place.phone}</a> : '—'}</TableCell>
              <TableCell className="truncate">{place.website ? <a href={place.website} target="_blank" rel="noopener noreferrer"
                className="hover:underline">{new URL(place.website).hostname}</a> : '—'}</TableCell>
              <TableCell>{place.rating ? `★ ${place.rating} (${place.reviews ?? 0})` : '—'}</TableCell>
              {filters.routing && <TableCell>{place.route ? <a href={place.route.url} target="_blank" rel="noopener noreferrer">
                {place.route.distance.toFixed(1)} km · {place.route.minutes} min</a> : '—'}</TableCell>}
              <TableCell>{place.address || '—'}{place.postalCode && <div className="mt-1 text-xs font-medium">{place.postalCode}</div>}</TableCell>
              <TableCell className="sticky right-0 bg-card px-3"><RowActions business={business} place={place} /></TableCell>
            </TableRow>
          })}</TableBody>
        </Table>
      </div>}
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm">
      {copy.page} {history.length}
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={lead.saving || history.length <= 1} onClick={() => business.search('previous')}>{copy.previous}</Button>
        <Button size="sm" variant="outline" disabled={lead.saving || !next.length} onClick={() => business.search('next')}>{copy.next}</Button>
      </div>
    </div>
  </Card>
}