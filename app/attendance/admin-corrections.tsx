'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { formatInTimeZone } from 'date-fns-tz'
import { EntityCell, StatusDot } from '@/app/components/documents/document-list'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogForm, DialogBody, DialogFooter, DialogClose } from '@/app/components/ui/dialog'
import { Label } from '@/app/components/ui/label'
import { NativeSelect } from '@/app/components/ui/native-select'
import { TableCell, TableRow } from '@/app/components/ui/table'
import { useLocalization } from '@/app/context/LocalizationContext'
import { AttendanceTable } from './components/attendance-table'
import { reviewAttendanceCorrection } from './clock-actions'
import { listCorrectionQueue, type QueueCursor, type QueueItem } from './correction-queue-actions'

const copy = 'attendance.settings.queue.'
const statuses = ['pending', 'approved', 'rejected', 'pending_adjustment'] as const
type Status = QueueItem['status'] | ''
type Scope = { actorId: string; siteId: string; locationId: string }
type Notice = { key: string; name?: string }

function Timestamp({ value, zone }: { value: string; zone: string }) {
  const { locale } = useLocalization()
  const date = new Date(value).toLocaleDateString(locale, { timeZone: zone, dateStyle: 'medium' })
  return <time className="tabular-nums" dateTime={value}>{date} {formatInTimeZone(value, zone, 'HH:mm:ss XXX')} ({zone})</time>
}

function Evidence({ row }: { row: QueueItem }) {
  const { t } = useLocalization()
  return <dl className="space-y-2 break-words text-xs [&_dt]:font-medium [&_dt]:text-muted-foreground">
    <div><dt>{t(copy + 'requested')}</dt><dd><Timestamp value={row.requestedAt} zone={row.timeZone} /></dd></div>
    <div><dt>{t(copy + 'original')}</dt><dd>{row.originalAt ? <Timestamp value={row.originalAt} zone={row.timeZone} /> : t(copy + 'missing')}</dd></div>
    <div><dt>{t(copy + 'proposed')}</dt><dd><Timestamp value={row.proposedAt} zone={row.timeZone} /></dd></div>
    <div><dt>{t(copy + 'reason')}</dt><dd>{row.reason}</dd></div>
    {row.reviewedAt && <div><dt>{t(copy + 'reviewed')}</dt><dd><Timestamp value={row.reviewedAt} zone={row.timeZone} /></dd></div>}
    {row.reviewReason && <div><dt>{t(copy + 'decisionReason')}</dt><dd>{row.reviewReason}</dd></div>}
  </dl>
}

function ReviewDialog({row, busy, decide}: {row: QueueItem; busy: boolean; decide: (event: FormEvent<HTMLFormElement>, row: QueueItem) => Promise<void>}) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value) }}>
    <DialogTrigger asChild><Button size="sm" variant="outline" disabled={busy}>{t(copy + 'review')}</Button></DialogTrigger>
    <DialogContent busy={busy} size="sm">
      <DialogHeader><DialogTitle>{t(copy + 'review')} · {row.displayName}</DialogTitle><DialogDescription>{row.branchName} · {t(`attendance.home.${row.action}`)}</DialogDescription></DialogHeader>
      <DialogForm onSubmit={async e => { await decide(e, row); setOpen(false) }}>
        <DialogBody className="grid gap-3"><Evidence row={row}/>
          <Label htmlFor={`reason-${row.id}`}>{t(copy + 'decisionReason')}</Label><Input id={`reason-${row.id}`} name="reason" required disabled={busy} maxLength={500} />
          <Label htmlFor={`decision-${row.id}`}>{t(copy + 'decision')}</Label>
          <NativeSelect id={`decision-${row.id}`} name="decision" required disabled={busy} defaultValue="" className="border-input bg-background text-foreground">
            <option value="" disabled>{t(copy + 'choose')}</option><option value="approved">{t(copy + 'approve')}</option><option value="rejected">{t(copy + 'reject')}</option>
          </NativeSelect>
        </DialogBody>
        <DialogFooter><DialogClose asChild><Button type="button" variant="outline" disabled={busy}>{t('common.cancel')}</Button></DialogClose>
          <Button type="submit" disabled={busy}>{t(copy + 'save')}</Button></DialogFooter>
      </DialogForm>
    </DialogContent>
  </Dialog>
}

function QueuePage({ actorId, siteId, locationId, status }: Scope & { status: Status }) {
  const { t } = useLocalization()
  const [pages, setPages] = useState<(QueueCursor | null)[]>([null])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const cursor = pages[pages.length - 1]
  const queue = useSWR(['correction-queue', actorId, siteId, locationId, status, cursor], () =>
    listCorrectionQueue({ siteId, locationId: locationId || null, status: status || null, cursor }))
  const page = queue.data?.data
  const failed = !!(queue.error || queue.data?.error)

  async function decide(event: FormEvent<HTMLFormElement>, row: QueueItem) {
    event.preventDefault()
    if (busy || !row.canReview || row.status !== 'pending') return
    const fields = new FormData(event.currentTarget)
    setBusy(true); setNotice(null)
    try {
      const result = await reviewAttendanceCorrection({ siteId, correctionId: row.id, decision: fields.get('decision'), reason: fields.get('reason') })
      const outcome = result.data?.decisionOutcome ?? result.data?.status
      if (outcome === 'pending_adjustment') setNotice({ key: copy + 'adjustmentNotice', name: row.displayName })
      else if (outcome === 'approved' || outcome === 'rejected') setNotice({ key: copy + outcome + 'Notice', name: row.displayName })
      else setNotice({ key: result.error === 'Sign in to continue.' ? 'attendance.settings.signIn' :
        result.error === 'Invalid attendance request.' ? 'attendance.settings.invalid' : copy + 'failed' })
      await queue.mutate()
    } catch { setNotice({ key: copy + 'retry' }) }
    finally { setBusy(false) }
  }

  return <>
    <div className="sm:justify-self-end">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void queue.mutate()}>{t(copy + 'refresh')}</Button>
    </div>
    <div className="min-w-0 space-y-4 sm:col-span-2">
    {notice && <p role={notice.name ? 'status' : 'alert'} className="text-sm">{t(notice.key, { name: notice.name ?? '' })}</p>}
    <AttendanceTable stacked label={t(copy + 'title')} columns={[t('attendance.home.employee'), t(copy + 'details'), t(copy + 'review')]}
      loading={!failed && !page} error={failed}
      message={failed ? t(copy + 'loadFailed') : pages.length > 1 && page?.rows.length === 0 ? t(copy + 'empty') : undefined}
      empty={page?.rows.length === 0 ? { title: t(copy + 'empty'), description: t(copy + 'emptyHint') } : undefined}>
      {page?.rows.map(row => <TableRow key={row.id} className="align-top">
        <TableCell className="space-y-2">
          <EntityCell name={row.displayName} secondary={row.employeeNumber ? t(copy + 'number', { number: row.employeeNumber }) : t(copy + 'employeeId', { id: row.employeeId })} />
          <p className="break-words text-xs text-muted-foreground">{row.branchName} · {t(`attendance.home.${row.action}`)}</p>
          <StatusDot status={row.status} label={t(copy + row.status)} />
        </TableCell>
        <TableCell><Evidence row={row} /></TableCell>
        <TableCell className="md:text-right">
          {row.status === 'pending_adjustment' ? <p className="text-xs text-muted-foreground">{t(copy + 'adjustmentHint')}</p> :
            row.status !== 'pending' ? <span aria-hidden>—</span> : !row.canReview ? <p className="text-xs text-muted-foreground">{t(copy + 'noSelfReview')}</p> :
            <ReviewDialog row={row} busy={busy} decide={decide} />}
        </TableCell>
      </TableRow>)}
    </AttendanceTable>
    {(pages.length > 1 || page?.next) && <div className="flex flex-wrap items-center justify-end gap-2 text-sm text-muted-foreground">
      <Button variant="outline" size="sm" disabled={busy || pages.length === 1} onClick={() => { setNotice(null); setPages(p => p.slice(0,-1)) }}>{t('attendance.home.previous')}</Button>
      <span>{t(copy + 'page', { page: pages.length })}</span>
      <Button variant="outline" size="sm" disabled={busy || !page?.next || !!queue.error} onClick={() => { if (page?.next) { setNotice(null); setPages([...pages, page.next]) } }}>{t('attendance.home.next')}</Button>
    </div>}
    </div>
  </>
}

export function AdminCorrections(scope: Scope) {
  const { t } = useLocalization()
  const [status, setStatus] = useState<Status>('pending')
  return <section className="grid min-w-0 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_auto]"><h2 className="text-lg font-semibold tracking-tight sm:col-span-2">{t(copy + 'title')}</h2>
    <div className="w-fit max-w-full space-y-2"><Label htmlFor="correction-status">{t(copy + 'filter')}</Label>
        <NativeSelect id="correction-status" value={status} onChange={e => setStatus(e.target.value as Status)} className="border-input bg-background text-foreground">
          <option value="">{t(copy + 'all')}</option>{statuses.map(value => <option key={value} value={value}>{t(copy + value)}</option>)}
        </NativeSelect></div>
    <QueuePage key={`${scope.actorId}:${scope.siteId}:${scope.locationId}:${status}`} {...scope} status={status} />
  </section>
}
