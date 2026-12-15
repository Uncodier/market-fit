'use client'

import { useEffect, useRef, useState } from 'react'
import QRCode from 'react-qr-code'
import { Skeleton } from '@/app/components/ui/skeleton'
import { ConfirmAction } from '../components/confirm-action'
import { Button } from '@/app/components/ui/button'
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader } from '@/app/components/ui/section-card'
import { useLocalization } from '@/app/context/LocalizationContext'
import { issueLivePreview, revokeLivePreview } from './actions'

export function LiveDisplay({ id, siteId, locationId, branchName }: { id?: string; siteId: string; locationId: string; branchName?: string }) {
  const { t } = useLocalization()
  const [running, setRunning] = useState(false)
  const [revoking, setRevoking] = useState(false)
  const [url, setUrl] = useState('')
  const [note, setNote] = useState('')
  const handle = useRef<string | null>(null)

  useEffect(() => {
    if (!running) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      setUrl('')
      const start = performance.now()
      try {
        const qr = await issueLivePreview({ siteId, locationId, displayId: handle.current })
        if (stopped) return
        // Do not depend on the kiosk's wall clock. Count the entire round trip
        // against the lifetime; the database checks the actual expiry on scan.
        const delay = 28000 - (performance.now() - start)
        if (!qr || delay <= 0) throw new Error()
        handle.current = qr.displayId
        setUrl(`${window.location.origin}/clock/live#preview=${qr.token}`)
        timer = setTimeout(() => void refresh(), delay)
      } catch {
        if (!stopped) { setRunning(false); setNote('attendance.settings.live.stopped') }
      }
    }
    void refresh()
    return () => { stopped = true; clearTimeout(timer) }
  }, [running, siteId, locationId])

  async function revoke() {
    setRunning(false); setUrl(''); setRevoking(true)
    try {
      const ok = await revokeLivePreview({ siteId, locationId })
      setNote(ok ? 'attendance.settings.live.revoked' : 'attendance.settings.live.revokeFailed')
    } catch { setNote('attendance.settings.live.revokeFailed') }
    finally { setRevoking(false) }
  }

  return <SectionCard id={id}>
    <SectionCardHeader title={[t('attendance.settings.live.title'), branchName].filter(Boolean).join(' · ')} description={t('attendance.settings.live.description')} />
    {(running || note) && <SectionCardContent>
      {running && !url && <div role="status" aria-busy="true"><span className="sr-only">{t('common.loading')}</span><Skeleton aria-hidden="true" className="size-48 max-w-full motion-reduce:animate-none"/></div>}
      {running && url && <figure className="w-fit max-w-full rounded-lg border bg-white p-6 text-center text-black">
        <QRCode title={t('attendance.settings.live.title')} value={url} size={192} className="mx-auto h-auto max-w-full" />
        <figcaption className="mt-3 text-sm">{t('attendance.settings.live.caption')}</figcaption>
      </figure>}
      {note && <p role={note.endsWith('revoked') ? 'status' : 'alert'} className="text-sm">{t(note)}</p>}
    </SectionCardContent>}
    <SectionCardFooter className="flex-wrap">
      <ConfirmAction destructive label={t('attendance.settings.live.revoke')} description={t('attendance.settings.live.confirm', {branch:branchName ?? locationId})} onConfirm={revoke}
        trigger={<Button type="button" variant="outline" size="sm" disabled={revoking || (running && !url)}>{t('attendance.settings.live.revoke')}</Button>} />
      <Button type="button" variant="outline" size="sm" disabled={running || revoking}
        onClick={() => { handle.current = null; setNote(''); setRunning(true) }}>{t('attendance.settings.live.start')}</Button>
    </SectionCardFooter>
  </SectionCard>
}
