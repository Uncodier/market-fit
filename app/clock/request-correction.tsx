"use client"

import { useRef, useState, type FormEvent } from "react"
import useSWR from "swr"
import { formatInTimeZone } from "date-fns-tz"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { requestAttendanceCorrection, listAttendanceCorrections } from "@/app/attendance/clock-actions"
import type { AttendanceReceipt } from "@/app/attendance/clock-contract"
import { ReceiptPolicyDetails } from "@/app/attendance/policies/receipt-policy-details"
import { browserTimeZone, zonedTaskInstant } from "@/lib/calendar/timezone"

import { Dialog, DialogContent, DialogHeader, DialogBody, DialogForm, DialogFooter, DialogTitle, DialogDescription } from '@/app/components/ui/dialog'
import { ClockSkeleton } from './clock-skeleton'
import { useClockText } from './clock-presentation'
import { CustomSelect } from '@/app/components/ui/custom-select'
import { Textarea } from '@/app/components/ui/textarea'

type Props = { actorId: string; siteId: string; locationId: string | null; receipts?: AttendanceReceipt[]; historyState?: "loading" | "error" | "ready" }
type Mode = 'missing' | AttendanceReceipt

function CorrectionForm({ siteId, locationId, mode, onSaved, onCancel, opener }: {
  siteId: string; locationId: string; mode: Mode; onSaved: () => void; onCancel: () => void; opener: HTMLButtonElement | null
}) {
  const { text, timestamp } = useClockText()
  const original = mode === 'missing' ? null : mode
  const zone = original?.timeZone ?? browserTimeZone()
  const retry = useRef<{ intent: string; id: string } | null>(null)
  const lock = useRef(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current) return
    const fields = new FormData(event.currentTarget)
    const [day,time] = String(fields.get('when')).split('T')
    const [y,m,d] = day.split('-').map(Number)
    let proposedAt: string
    try { proposedAt = zonedTaskInstant(new Date(y,m-1,d,12),time,zone) }
    catch { setError('invalidTime'); return }
    const change = { siteId, locationId: original?.locationId ?? locationId, punchId: original?.id ?? null,
      action: original?.action ?? (fields.get('action') === 'out' ? 'out' : 'in'), proposedAt, reason: String(fields.get('reason')).trim() }
    const intent = JSON.stringify(change)
    lock.current = true; setBusy(true); setError('')
    try {
      if (retry.current?.intent !== intent) retry.current = { intent, id: crypto.randomUUID() }
      const result = await requestAttendanceCorrection({ ...change, requestId: retry.current.id })
      if (!result.data) { setError('correctionFailed'); return }
      onSaved()
    } catch { setError('correctionFailed') }
    finally { lock.current = false; setBusy(false) }
  }
  return <Dialog open onOpenChange={open=>{ if(!open && !lock.current) onCancel() }}><DialogContent size="md" busy={busy} onCloseAutoFocus={e=>{
    if(opener?.isConnected){e.preventDefault();opener.focus()}
  }}><DialogForm onSubmit={submit} aria-busy={busy}>
    <DialogHeader><DialogTitle>{text(original ? 'correctionTitle' : 'missingTitle')}</DialogTitle><DialogDescription>{text('reviewHint')}</DialogDescription></DialogHeader>
    <DialogBody><fieldset disabled={busy} className="grid min-w-0 gap-3">
    {original ? <div className="break-words border-l-2 pl-3 text-xs"><p>{text(`action.${original.action}`)} · {timestamp(original.recordedAt,zone)} ({zone})</p><p>{text('receiptId',{id:original.id})}</p></div> : <div className="grid gap-1.5">
      <Label htmlFor="fix-action">{text('missingAction')}</Label><CustomSelect id="fix-action" name="action" className="appearance-none"><option value="in">{text('action.in')}</option><option value="out">{text('action.out')}</option></CustomSelect>
    </div>}
    <div className="grid gap-1.5"><Label htmlFor="fix-time">{text('proposed',{zone})}</Label><Input className="min-w-0" id="fix-time" name="when" required type="datetime-local" defaultValue={original ? formatInTimeZone(original.recordedAt,zone,"yyyy-MM-dd'T'HH:mm") : ''} /></div>
    <div className="grid gap-1.5"><Label htmlFor="fix-reason">{text('reason')}</Label><Textarea id="fix-reason" name="reason" required maxLength={500} rows={2} /></div>
    {error && <p role="alert" className="text-destructive">{text(error)}</p>}
    </fieldset></DialogBody><DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{text('cancel')}</Button>
      <Button type="submit" disabled={busy}>{text(busy ? 'submitting' : 'submit')}</Button></DialogFooter>
  </DialogForm></DialogContent></Dialog>
}

export function CorrectionRequest({ actorId, siteId, locationId, receipts = [], historyState = 'ready' }: Props) {
  const { text, timestamp, stateLabel } = useClockText()
  const [mode, setMode] = useState<Mode | null>(null), [saved, setSaved] = useState(false)
  const list = useSWR(locationId ? ['my-clock-corrections',actorId,siteId] : null, () => listAttendanceCorrections({siteId, scope:'personal'}))
  const [opener,setOpener] = useState<HTMLButtonElement|null>(null)
  const begin = (next: Mode, button: HTMLButtonElement) => { setOpener(button); setSaved(false); setMode(next) }
  const form = mode && locationId && <CorrectionForm key={mode === 'missing' ? mode : mode.id} {...{siteId,locationId,mode,opener}} onCancel={()=>setMode(null)} onSaved={()=>{
    setMode(null);setSaved(true);void list.mutate()
  }}/>
  return <section className="grid min-w-0 gap-3 border-t pt-4">
    <h2 className="text-base font-semibold">{text('receipts')}</h2>
    {historyState === 'error' ? <p role="alert">{text('receiptsError')}</p> : historyState === 'loading' ? <ClockSkeleton shape="rows" label={text('receiptsLoading')}/> : receipts.length ?
      <ul className="divide-y rounded-md border">{receipts.map(r => <li key={r.id} className="grid gap-3 px-3 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="grid min-w-0 gap-1"><span className="font-medium">{text(`action.${r.action}`)}</span>
          <time className="text-muted-foreground" dateTime={r.recordedAt}>{timestamp(r.recordedAt,r.timeZone)} · {r.timeZone}</time><ReceiptPolicyDetails receipt={r}/></div>
          {locationId && <Button size="sm" type="button" variant="outline" disabled={mode !== null} onClick={e=>begin(r,e.currentTarget)}>{text('correct')}</Button>}</div>
      </li>)}</ul> : <p className="rounded-md bg-muted/40 p-3 text-muted-foreground">{text('receiptsEmpty')}</p>}
    {locationId && <>
      <Button className="justify-self-start" type="button" variant="outline" disabled={mode !== null} onClick={e=>begin('missing',e.currentTarget)}>{text('missing')}</Button>
      {form}
      {saved && <p role="status">{text('saved')}</p>}
      <details className="border-t pt-3"><summary className="cursor-pointer font-medium">{text('requests')}</summary>
        {list.error || list.data?.error ? <p role="alert">{text('requestsError')}</p> : !list.data ? <ClockSkeleton shape="rows" label={text('loading')}/> : list.data.data?.length ? <ul className="mt-2 divide-y">{list.data.data.map(c=><li className="grid gap-1 py-2" key={c.id}>
          <p className="font-medium">{text(c.punchId ? 'correctionTitle' : 'missingTitle')} · {text(`action.${c.action}`)}</p>
          <p className="text-muted-foreground">{timestamp(c.proposedAt)} · {stateLabel(c.status)}</p></li>)}</ul> : <p className="mt-2 text-muted-foreground">{text('requestsEmpty')}</p>}
      </details>
    </>}
  </section>
}
