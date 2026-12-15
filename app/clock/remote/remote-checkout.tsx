'use client'

import { useRef, useState } from 'react'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { confirmRemoteCheckout, getRemoteStatus } from '@/app/attendance/policies/actions'

import { ClockSkeleton } from '../clock-skeleton'
import { useClockText } from '../clock-presentation'

export function RemoteCheckout({ actorId, siteId, onRecorded }: { actorId: string; siteId: string; onRecorded: () => unknown }) {
  const { text, timestamp } = useClockText()
  const [receipt, setReceipt] = useState<{ id: string; recordedAt: string; timeZone: string } | null>(null)
  const status = useSWR(['remote-checkout', actorId, siteId], () => getRemoteStatus({ siteId }))
  const request = useRef<{ openingId: string; ruleId: string; requestId: string } | null>(null)
  const lock = useRef(false), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false)
  const open = status.data
  if (!status.error && !open && !receipt && !failed) return <ClockSkeleton label={text('checking')} shape="scan" />
  if (!status.error && !open?.available && !receipt && !failed) return null
  return <section className="grid gap-3 rounded-lg border bg-muted/30 p-3">
    <h2 className="font-semibold">{text('remoteTitle')}</h2>
    {status.error ? <p role="alert">{text('remoteError')}</p> : open?.available && <>
      <p>{text('remoteInfo',{branch:open.branchName,zone:open.timeZone})}</p>
      <Button disabled={busy} onClick={async () => {
        if (lock.current) return
        lock.current = true; setBusy(true); setFailed(false); setReceipt(null)
        try {
          if (request.current?.openingId !== open.openingId || request.current.ruleId !== open.ruleId) request.current = {
            openingId: open.openingId, ruleId: open.ruleId, requestId: crypto.randomUUID(),
          }
          const out = await confirmRemoteCheckout({ siteId, ...request.current })
          setReceipt(out)
        } catch { setFailed(true) }
        finally { await Promise.allSettled([status.mutate(), Promise.resolve().then(onRecorded)]); lock.current = false; setBusy(false) }
      }}>{text(busy ? 'checking' : 'remoteConfirm')}</Button>
    </>}
    {(receipt || failed) && <p className="break-words" role="status">{receipt ? text('remoteRecorded',{time:timestamp(receipt.recordedAt,receipt.timeZone), zone:receipt.timeZone, id:receipt.id}) : text('remoteFailed')}</p>}
  </section>
}
