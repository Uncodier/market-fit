'use client'

import { useId, useState, type FormEvent } from 'react'
import { QrShareRow } from '@/app/components/settings/QrShareRow'
import { useLocalization } from '@/app/context/LocalizationContext'
import { ConfirmAction } from './components/confirm-action'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Label } from '@/app/components/ui/label'
import { SectionCard, SectionCardContent, SectionCardFooter } from '@/app/components/ui/section-card'
import { configureAttendanceSign, getAttendanceSign, revokeAttendanceSign } from './clock-actions'

const coordinates = [
  ['latitude', -90, 90, 'any'], ['longitude', -180, 180, 'any'],
  ['radius', 1, 2000, 1], ['accuracy', 1, 200, 1],
] as const

function errorKey(error: string, fallback: string) {
  if (error === 'Sign in to continue.') return 'attendance.settings.signIn'
  if (error === 'Invalid attendance request.') return 'attendance.settings.invalid'
  return `attendance.settings.sign.${fallback}`
}

type Branch = { siteId: string; locationId: string; name: string }

export function BranchSign(props: Branch) {
  // Never reuse a revealed token, a form, or pending requests across scopes.
  return <ScopedSign key={`${props.siteId}:${props.locationId}`} {...props} />
}

function ScopedSign({ siteId, locationId, name }: Branch) {
  const { t } = useLocalization()
  const prefix = useId()
  const [url, setUrl] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const signUrl = (token: string) => `${window.location.origin}/clock#sign=${encodeURIComponent(token)}`

  async function configure(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    setBusy(true); setNote(''); setUrl('')
    try {
      const result = await configureAttendanceSign({ siteId, locationId, latitude: Number(form.get('latitude')),
        longitude: Number(form.get('longitude')), radiusMeters: Number(form.get('radius')),
        maxAccuracyMeters: Number(form.get('accuracy')), timeZone: String(form.get('zone')).trim() })
      if (!result.data) { setNote(errorKey(result.error, 'issueFailed')); return }
      if (result.data.locationId !== locationId) { setNote('attendance.settings.sign.issueUnknown'); return }
      setUrl(signUrl(result.data.token)); setNote('attendance.settings.sign.issued')
    } catch { setNote('attendance.settings.sign.issueUnknown') } finally { setBusy(false) }
  }

  async function revoke() {
    if (busy) return
    setBusy(true); setNote(''); setUrl('')
    try {
      const result = await revokeAttendanceSign({ siteId, locationId })
      if (result.error) setNote(errorKey(result.error, 'revokeFailed'))
      else setNote(result.data === true ? 'attendance.settings.sign.revoked' : 'attendance.settings.sign.revokeUnknown')
    } catch { setNote('attendance.settings.sign.revokeUnknown') } finally { setBusy(false) }
  }

  async function showCurrent() {
    if (busy) return
    setBusy(true); setNote(''); setUrl('')
    try {
      const result = await getAttendanceSign({ siteId, locationId })
      if (result.data?.enabled && result.data.locationId === locationId) setUrl(signUrl(result.data.token))
      else if (result.data?.enabled) setNote('attendance.settings.sign.readFailed')
      else setNote(result.error ? errorKey(result.error, 'readFailed') : result.data?.enabled === false ? 'attendance.settings.sign.inactive' : 'attendance.settings.sign.readFailed')
    } catch { setNote('attendance.settings.sign.readFailed') } finally { setBusy(false) }
  }

  const title = t('attendance.settings.sign.title', { branch: name })
  return <SectionCard>
    <SectionCardContent className="pt-5">
      {busy ? <div role="status" aria-busy="true" aria-label={t('common.loading')} className="flex items-center gap-4">
        <Skeleton aria-hidden="true" className="size-20 motion-reduce:animate-none"/><Skeleton aria-hidden="true" className="h-5 w-1/2 motion-reduce:animate-none"/>
      </div> : url ? <QrShareRow printable url={url} filename={`${locationId}-attendance-qr.png`} labels={{
        qrTitle: title, qrHeading: t('attendance.settings.sign.qrHeading'), scanHint: t('attendance.settings.sign.scanHint'),
        download: t('attendance.settings.sign.download'), linkHeading: t('attendance.settings.sign.linkHeading'),
        description: t('attendance.settings.sign.linkDescription', { branch: name }), copy: t('attendance.settings.sign.copy'),
        open: t('attendance.settings.sign.open'), copied: t('attendance.settings.sign.copied'), copyFailed: t('attendance.settings.sign.copyFailed'),
      }} /> : <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{t('attendance.settings.sign.showHint', { branch: name })}</p>
        <Button size="sm" type="button" variant="outline" disabled={busy} onClick={showCurrent}>{t('attendance.settings.sign.current')}</Button>
      </div>}
      {note && <p role={['issued', 'inactive', 'revoked'].includes(note.split('.').at(-1) ?? '') ? 'status' : 'alert'} className="text-sm">{t(note)}</p>}
    </SectionCardContent>
    <details className="border-t border-border/70">
      <summary className="cursor-pointer px-5 py-3 text-sm font-medium">{t('attendance.settings.sign.configure')}</summary>
      <form onSubmit={configure}>
        <SectionCardContent>
          <p className="text-sm text-muted-foreground">{t('attendance.settings.sign.description')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {coordinates.map(([id, min, max, step]) => <div key={id} className="space-y-2">
              <Label htmlFor={`${prefix}-${id}`}>{t(`attendance.settings.sign.${id}`)}</Label>
              <Input type="number" id={`${prefix}-${id}`} name={id} required min={min} max={max} step={step}
                defaultValue={id === 'radius' ? 100 : id === 'accuracy' ? 30 : undefined} />
            </div>)}
            <div className="space-y-2"><Label htmlFor={`${prefix}-zone`}>{t('attendance.settings.sign.zone')}</Label>
              <Input id={`${prefix}-zone`} name="zone" required placeholder="America/Mexico_City" /></div>
          </div>
        </SectionCardContent>
        <SectionCardFooter className="flex-wrap">
          <ConfirmAction destructive label={t('attendance.settings.sign.revoke')} description={t('attendance.settings.sign.confirm', { branch: name })} onConfirm={revoke}
            trigger={<Button type="button" variant="outline" size="sm" disabled={busy}>{t('attendance.settings.sign.revoke')}</Button>} />
          <Button type="submit" variant="outline" size="sm" disabled={busy}>{t('attendance.settings.sign.issue')}</Button>
        </SectionCardFooter>
      </form>
    </details>
  </SectionCard>
}
