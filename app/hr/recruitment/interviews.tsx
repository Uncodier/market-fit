'use client'

import { useState } from 'react'
import { addMonths, format, parseISO } from 'date-fns'
import { buildMonthCalendarDays } from '@/app/reservations/components/reservation-calendar-utils'
import { DocumentListRow, StatusDot } from '@/app/components/documents/document-list'
import { Button } from '@/app/components/ui/button'
import { ChevronLeft, ChevronRight } from '@/app/components/ui/icons'
import { TableCell } from '@/app/components/ui/table'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'
import { cn } from '@/lib/utils'
import { CandidateCell, CandidateLink, CollectionTable, OpeningLink, type CollectionProps } from './collections'
import type { Application } from './model'

type Slot = Application['interviews'][number]
type Event = { row: Application; slot: Slot; day: string }
const key = (date: Date) => format(date, 'yyyy-MM-dd')

function time(slot: Slot) {
  const start = parseISO(slot.starts)
  const end = parseISO(slot.ends)
  return `${format(start, 'HH:mm')} – ${format(end, key(start) === key(end) ? 'HH:mm' : 'MMM d, HH:mm')}`
}

function Feedback({ event: { slot, row }, now }: { event: Event; now: number }) {
  if (slot.rating) return <StatusDot status="completed" label={`Feedback recorded · ${slot.rating}/5`} />
  if (Date.parse(slot.starts) > now) return <StatusDot status="new" label="Scheduled" />
  if (Date.parse(slot.ends) > now) return <StatusDot status="active" label="In progress" />
  if (row.stage === 'Interview') return <StatusDot status="pending" label="Feedback due" />
  return <StatusDot status="draft" label="No feedback" />
}

export function Interviews({ data, select, profile, linkJobs, calendar }: CollectionProps & { calendar: boolean }) {
  const [now] = useState(() => Date.now())
  const [date, setDate] = useState(() => new Date())
  const events = data.rows.flatMap(row => row.interviews.filter(slot => !slot.cancelled).map(slot => ({
    row, slot, day: key(parseISO(slot.starts)),
  }))).sort((a, b) => Date.parse(a.slot.starts) - Date.parse(b.slot.starts))
  const days = buildMonthCalendarDays(date.getFullYear(), date.getMonth())
  const selected = events.filter(event => event.day === key(date))
  const ordered=events.map(event=>event.row)
  const today = key(new Date(now))
  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">Local time · {Intl.DateTimeFormat().resolvedOptions().timeZone}
      {data.total > data.rows.length && ' · Only interviews from this page are shown.'}</p>
    {!calendar ? <CollectionTable title="Interviews" headers={['Candidate', 'Opening', 'Date', 'Local time', 'Stage', 'Feedback']}>
      {events.map(event => {
        const { row, slot, day } = event
        return <DocumentListRow key={slot.id} onClick={() => select(row,ordered)}>
          <CandidateCell {...{row,select,profile,ordered}} />
          <TableCell><OpeningLink {...{row,data,linkJobs}}/></TableCell>
          <TableCell className="whitespace-nowrap">{day}</TableCell>
          <TableCell className="whitespace-nowrap tabular-nums">{time(slot)}</TableCell>
          <TableCell>{row.stage}</TableCell>
          <TableCell><Feedback event={event} now={now} /></TableCell>
        </DocumentListRow>
      })}
    </CollectionTable> : <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <section aria-label="Interview calendar" className="overflow-hidden rounded-xl border bg-background">
        <header className="flex flex-wrap items-center justify-between gap-2 p-3">
          <h3 className="font-medium" aria-live="polite">{format(date, 'MMMM yyyy')}</h3>
          <div className="flex items-center gap-1">
            <ToolbarIconButton label="Previous month" onClick={() => setDate(addMonths(date, -1))}><ChevronLeft /></ToolbarIconButton>
            <Button size="sm" variant="outline" onClick={() => setDate(new Date())}>Today</Button>
            <ToolbarIconButton label="Next month" onClick={() => setDate(addMonths(date, 1))}><ChevronRight /></ToolbarIconButton>
          </div>
        </header>
        <div className="grid grid-cols-7 text-center text-xs">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => <span key={day} className="bg-muted py-2 text-muted-foreground">{day}</span>)}
          {days.map(({ dateStr, day, isCurrentMonth }) => {
            const slots = events.filter(event => event.day === dateStr)
            const active = dateStr === key(date)
            return <div key={dateStr}
              className={cn('relative flex min-h-14 min-w-0 flex-col items-center gap-1 border-t p-1 hover:bg-accent md:min-h-24 md:items-start md:p-2',
                !isCurrentMonth && 'text-muted-foreground', active && 'bg-primary/5 ring-1 ring-inset ring-primary')}>
              <button type="button" aria-pressed={active} aria-current={dateStr === today ? 'date' : undefined}
                aria-label={`${dateStr}, ${slots.length} interviews`} onClick={() => setDate(parseISO(dateStr))}
                className={cn('grid size-6 place-items-center rounded-full after:absolute after:inset-0', dateStr === today && 'bg-primary text-primary-foreground')}>{day}</button>
              {slots.length > 0 && <>
                <span className="rounded-full bg-primary/10 px-1.5 text-primary md:hidden">{slots.length}</span>
                {slots.slice(0, 2).map(({ row, slot }) => <CandidateLink key={slot.id} {...{row,select,profile,ordered}}
                  className="relative hidden w-full truncate rounded bg-primary/10 px-1 text-left text-primary hover:underline md:block">
                  {format(parseISO(slot.starts), 'HH:mm')} {row.name}
                </CandidateLink>)}
                {slots.length > 2 && <span className="hidden md:block">+{slots.length - 2} more</span>}
              </>}
            </div>
          })}
        </div>
      </section>
      <aside aria-live="polite" className="space-y-3 rounded-xl border bg-background p-4 text-sm">
        <h3 className="font-semibold">{format(date, 'EEEE, MMMM d')}</h3>
        {!selected.length && <p className="text-muted-foreground">No interviews on this date in the current results.</p>}
        {selected.map(event => <article key={event.slot.id}
          className="relative grid w-full gap-1 break-words rounded-lg border p-3 text-left hover:bg-accent">
          <span className="tabular-nums text-muted-foreground">{time(event.slot)}</span>
          <CandidateLink row={event.row} {...{select,profile,ordered}} className="text-left font-semibold after:absolute after:inset-0 hover:underline">{event.row.name}</CandidateLink>
          <span><OpeningLink row={event.row} {...{data,linkJobs}}/></span>
          <Feedback now={now} event={event} />
        </article>)}
      </aside>
    </div>}
  </div>
}