'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { useLocalization } from '@/app/context/LocalizationContext'
import { openPersonalDetails, savePersonalDetails } from '@/app/hr/dossier/actions'
import type { Scope } from '@/app/hr/dossier/contract'
import type { PersonalDetails } from '@/app/hr/dossier/personal-details-contract'

const fields = [
  ['email', 'email', 254], ['phone', 'tel', 40], ['birth_date', 'date', 10],
  ['address', 'text', 500], ['emergency_name', 'text', 160], ['emergency_phone', 'tel', 40],
] as const

export function EmployeePersonalDetails({ scope }: { scope?: Scope }) {
  const { t } = useLocalization()
  const text = (key: string) => t(`workforce.employee.personal.${key}`)
  const [data, setData] = useState<Awaited<ReturnType<typeof openPersonalDetails>>>(null)
  const [editing, edit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const locked = useRef(false), ticket = useRef(0)

  function close() { ticket.current++; locked.current = false; setData(null); edit(false); setBusy(false); setNotice('') }
  useLayoutEffect(() => {
    const invalidate = () => { ticket.current++ }
    const hide = () => { if (document.hidden) close() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', close)
    return () => {
      invalidate()
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', close)
    }
  }, [])

  async function run(input?: PersonalDetails) {
    if (!scope || locked.current) return
    locked.current = true; setBusy(true); setNotice('')
    const request = ++ticket.current
    let saved = false
    try {
      if (input) {
        saved = await savePersonalDetails(scope, input)
        if (!saved) throw new Error()
      }
      if (request !== ticket.current) return
      const next = await openPersonalDetails(scope)
      if (request !== ticket.current) return
      if (!next) throw new Error()
      setData(next); edit(false)
      if (saved) setNotice('saved')
    } catch {
      if (request === ticket.current) {
        setData(null); edit(false); setNotice(saved ? 'reload' : input ? 'saveFailed' : 'unavailable')
      }
    } finally {
      if (request === ticket.current) { locked.current = false; setBusy(false) }
    }
  }

  return <section className="space-y-3 border-t pt-4" aria-busy={busy}>
    <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{text('title')}</h3>
    {notice && <p role={notice === 'saved' ? 'status' : 'alert'} className="text-sm">{text(notice)}</p>}
    {!scope ? <p className="text-sm text-muted-foreground">{text('preview')}</p> : !data ?
      <Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => void run()}>{busy ? t('workforce.dossier.working') : text('open')}</Button> : <>
      {editing ? <form onSubmit={event => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const value = (key: keyof PersonalDetails) => String(form.get(key) ?? '').trim() || null
        void run({ email:value('email'), phone:value('phone'), birth_date:value('birth_date'), address:value('address'),
          emergency_name:value('emergency_name'), emergency_phone:value('emergency_phone') })
      }}><fieldset disabled={busy} className="space-y-3">
        {fields.map(([key, type, maxLength]) => <label className="grid gap-1 text-sm" key={key}>
          {text(key)}{key === 'address' ? <Textarea name={key} maxLength={maxLength} defaultValue={data.details[key] ?? ''} rows={2} /> :
            <Input name={key} type={type} maxLength={maxLength} defaultValue={data.details[key] ?? ''} />}
        </label>)}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" type="submit">{text('save')}</Button>
          <Button size="sm" type="button" variant="outline" onClick={() => edit(false)}>{t('common.cancel')}</Button>
        </div>
      </fieldset></form> : <dl className="divide-y text-sm">
        {fields.map(([key]) => <div key={key} className="space-y-1 py-2">
          <dt className="text-muted-foreground">{text(key)}</dt><dd className="whitespace-pre-wrap break-words">{data.details[key] || '—'}</dd>
        </div>)}
      </dl>}
      <div className="flex flex-wrap gap-2">
        {data.canEdit && !editing && <Button size="sm" type="button" variant="outline" onClick={() => edit(true)}>{text('edit')}</Button>}
        <Button size="sm" type="button" variant="ghost" onClick={close}>{text('hide')}</Button>
      </div>
    </>}
  </section>
}