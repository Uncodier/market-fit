'use client'

import { useState, type ReactNode } from 'react'
import { Button } from '@/app/components/ui/button'
import { scanLivePreview } from '@/app/attendance/live/actions'
import { ClockCard, useClockText } from '../clock-presentation'

export function LiveClockCard({ children, signedIn }: { children: ReactNode; signedIn: boolean }) {
  const { text } = useClockText()
  return <ClockCard titleKey="liveTitle">
    <p className="rounded-md border bg-muted/40 p-3"><strong className="mb-1 block">{text('notRecorded')}</strong>{text('liveInfo')}</p>
    {!signedIn && <p>{text('liveSignIn')}</p>}{children}
    <p className="border-t pt-3 text-muted-foreground">{text('liveContact')}</p>
  </ClockCard>
}

export function LiveScan() {
  const { text } = useClockText()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ key: string; branch?: string } | null>(null)
  async function check() {
    setBusy(true); setNote(null)
    const token = new URLSearchParams(window.location.hash.slice(1)).get('preview')
    try {
      const result = await scanLivePreview({ token })
      setNote(result ? {key:'liveChecked', branch:result.branchName} : {key:'liveExpired'})
    } catch { setNote({key:'liveError'}) }
    finally { setBusy(false) }
  }
  return <><Button type="button" variant="outline" disabled={busy} onClick={() => void check()}>
    {text(busy ? 'checking' : 'liveCheck')}</Button>{note && <p role="status">{text(note.key,{branch:note.branch ?? ''})}</p>}</>
}
