'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { useSWRConfig } from 'swr'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogForm, DialogBody, DialogFooter, DialogClose } from '@/app/components/ui/dialog'
import { Input } from '@/app/components/ui/input'
import { Label } from '@/app/components/ui/label'
import { Textarea } from '@/app/components/ui/textarea'
import { useLocalization } from '@/app/context/LocalizationContext'
import { requestAdminAttendanceCorrection } from '../correction-queue-actions'

export function RowCorrectionDialog({ siteId, actorId, punchId, name, branch, action, recordedAt }: {
  siteId: string; actorId: string; punchId: string; name: string; branch: string; action: 'in' | 'out'; recordedAt: string
}) {
  const { t, locale } = useLocalization()
  const text = (key: string) => t(`attendance.home.${key}`)
  const { mutate } = useSWRConfig()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const pending = useRef(false)
  const request = useRef<{ signature: string; id: string } | null>(null)
  const original = new Date(recordedAt)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const values = new FormData(event.currentTarget)
    const timestamp = Date.parse(`${values.get('proposedAt')}Z`)
    const reason = String(values.get('reason') ?? '').trim()
    if (!Number.isFinite(timestamp) || timestamp > Date.now() || timestamp === Math.floor(+original / 1000) * 1000 || !reason) {
      setError('correctionInvalid')
      return
    }
    const proposedAt = new Date(timestamp).toISOString()
    const signature = JSON.stringify([punchId, proposedAt, reason])
    pending.current = true
    setBusy(true)
    setError('')
    try {
      if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() }
      const result = await requestAdminAttendanceCorrection({ siteId, punchId, proposedAt, reason, requestId: request.current.id })
      if (!result.data) { setError('correctionFailed'); return }
      setSubmitted(true)
      setOpen(false)
      void mutate(key => Array.isArray(key) && key[0] === 'correction-queue' && key[1] === actorId && key[2] === siteId,
        undefined, { revalidate: true })
    } catch { setError('correctionFailed') }
    finally { pending.current = false; setBusy(false) }
  }

  return <Dialog open={open} onOpenChange={value => { if (!busy) { setOpen(value); setError('') } }}>
    <DialogTrigger asChild><Button size="sm" variant="outline" disabled={submitted}>
      {text(submitted ? 'correctionSubmitted' : 'correctionCreate')}
    </Button></DialogTrigger>
    {submitted && <span role="status" className="sr-only">{text('correctionSubmitted')}</span>}
    {open && <DialogContent busy={busy} size="sm">
      <DialogHeader>
        <DialogTitle>{text('correctionCreate')} · {name}</DialogTitle>
        <DialogDescription>{branch} · {text(action)} · {original.toLocaleString(locale, { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'medium' })} UTC</DialogDescription>
      </DialogHeader>
      <DialogForm onSubmit={submit}>
        <DialogBody className="grid gap-3">
          <p className="text-sm text-muted-foreground">{text('correctionReview')}</p>
          <Label htmlFor={`${id}-time`}>{text('correctionProposedAt')}</Label>
          <Input id={`${id}-time`} name="proposedAt" type="datetime-local" step={1} required disabled={busy}
            defaultValue={original.toISOString().slice(0, 19)} max={new Date().toISOString().slice(0, 19)} />
          <Label htmlFor={`${id}-reason`}>{text('manualReason')}</Label>
          <Textarea id={`${id}-reason`} name="reason" required maxLength={500} disabled={busy} rows={3} />
          {error && <p role="alert" className="text-sm text-destructive">{text(error)}</p>}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline" disabled={busy}>{t('common.cancel')}</Button></DialogClose>
          <Button type="submit" disabled={busy}>{text(busy ? 'manualSaving' : 'correctionSend')}</Button>
        </DialogFooter>
      </DialogForm>
    </DialogContent>}
  </Dialog>
}