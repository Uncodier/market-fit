import { useState } from 'react'
import useSWR from 'swr'
import { AttendanceRowsSkeleton } from '../components/attendance-skeletons'
import { ConfirmAction } from '../components/confirm-action'
import { Button } from '@/app/components/ui/button'
import { approveTimesheet, reviewTimesheet } from './actions'
import { useTimesheetCopy } from './presentation'

const issueKeys = new Map<string, 'open' | 'unmatchedIn' | 'unmatchedOut'>([
  ['Open clock-in', 'open'], ['Unmatched or ambiguous clock-in', 'unmatchedIn'],
  ['Unmatched or ambiguous clock-out', 'unmatchedOut'],
])

type Interval = Awaited<ReturnType<typeof reviewTimesheet>>['rows'][number]

function IntervalEvidence({ row }: { row: Interval }) {
  const { text, locale } = useTimesheetCopy()
  const timestamp = (instant: string) => new Date(instant).toLocaleString(locale, { timeZone: row.time_zone })
  const issueKey = row.issue && issueKeys.get(row.issue)
  const references = [
    ['first', row.start_source_id], ['last', row.end_source_id],
    ['firstCorrection', row.start_correction_id], ['lastCorrection', row.end_correction_id],
  ] as const

  return <li className="space-y-1 border-b py-2">
    <p className="font-medium">{timestamp(row.start_at)}{row.end_at && ` – ${timestamp(row.end_at)}`} ({row.time_zone})</p>
    <p>{issueKey ? text(issueKey) : row.issue || text('minutes', { count: row.minutes ?? '—' })}
      {(row.start_correction_id || row.end_correction_id) && <span> · {text('corrected')}</span>}
    </p>
    <details>
      <summary className="cursor-pointer text-muted-foreground">{text('sources')}</summary>
      <dl className="mt-2 grid gap-2 rounded-md bg-muted/50 p-3 sm:grid-cols-2">
        {references.map(([key, id]) => id && <div key={key}>
          <dt className="text-xs text-muted-foreground">{text(key)}</dt><dd className="break-all font-mono text-xs">{id}</dd>
        </div>)}
      </dl>
    </details>
  </li>
}

export function Review({ siteId, actorId, employeeId, locationId, day, onQueued }: {
  siteId: string; actorId: string; employeeId: string; locationId: string; day: string; onQueued: () => void
}) {
  const { text } = useTimesheetCopy()
  const input = { siteId, employeeId, locationId, day }
  const result = useSWR(['timesheet-review', actorId, siteId, employeeId, locationId, day], () => reviewTimesheet(input))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<'queued' | 'approveError' | null>(null)
  const sheet = result.data

  async function approve(revision: string) {
    setBusy(true)
    setMessage(null)
    try {
      const decision = await approveTimesheet({ ...input, revision })
      if (decision.outcome === 'pending_adjustment') {
        setMessage('queued')
        onQueued()
      }
      await result.mutate()
    } catch {
      setMessage('approveError')
    } finally {
      setBusy(false)
    }
  }

  if (result.error) return <p role="alert">{text('reviewError')} <Button size="sm" onClick={() => void result.mutate()}>{text('retry')}</Button></p>
  if (!sheet) return <AttendanceRowsSkeleton label={text('loading')} />
  return <section className="grid min-w-0 gap-2 border-t pt-3">
    <h3 className="font-semibold">{text(sheet.approval ? 'approved' : 'review')}</h3>
    {sheet.pending && <p role="alert">{text('pending')}</p>}
    {sheet.rows.length ? <ul>{sheet.rows.map(row => <IntervalEvidence key={row.start_source_id} row={row}/>)}</ul> : <p>{text('noTime')}</p>}
    {sheet.approval ? <p className="break-words">{text('immutable', { id: sheet.approval })} · {sheet.approvedAt}</p> : <p>{text('final')}</p>}
    <div className="flex flex-wrap gap-2">
      {!sheet.approval && <ConfirmAction key={`${sheet.ready}:${sheet.revision}`} label={text('approve')} description={`${day} · ${text('final')}`} onConfirm={() => approve(sheet.revision)}
        trigger={<Button size="sm" disabled={!sheet.ready || busy}>{text('approve')}</Button>} />}
      <Button size="sm" variant="outline" onClick={() => void result.mutate()}>{text('refresh')}</Button>
    </div>
    {message && <p role={message === 'approveError' ? 'alert' : 'status'}>{text(message)}</p>}
  </section>
}
