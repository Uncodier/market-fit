"use client"

import { useSyncExternalStore, useRef, useState } from "react"
import useSWR from "swr"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { getAttendanceReceipts, punchAttendance, scanAttendanceSign } from "@/app/attendance/clock-actions"
import { ClockLogin } from "./clock-login"
import { enrollAtSign, myEnrollment } from "./enrollment-actions"
import { CorrectionRequest } from "./request-correction"
import { MyAttendanceSites } from "./my-sites"
import { createClient } from "@/lib/supabase/client"
import { NavigationLink } from "@/app/components/navigation/NavigationLink"

import { ClockSkeleton } from './clock-skeleton'
import { ClockCard, useClockText } from "./clock-presentation"

const readFix = () => new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, {
  enableHighAccuracy: true, maximumAge: 0, timeout: 15000,
}))

function subscribeHash(listener: () => void) { window.addEventListener('hashchange',listener); return () => window.removeEventListener('hashchange',listener) }
const readToken = () => new URLSearchParams(window.location.hash.slice(1)).get('sign') ?? ''

export function PersonalClock({ actorId, accountLabel }: { actorId: string | null; accountLabel?: string }) {
  const token = useSyncExternalStore(subscribeHash,readToken,()=>"")
  return <ClockSession key={JSON.stringify([actorId,token])} actorId={actorId} token={token} accountLabel={accountLabel} />
}

function ClockSession({ actorId, token, accountLabel }: { actorId: string | null; token: string; accountLabel?:string }) {
  const { text, timestamp, stateLabel } = useClockText()
  const [confirmed, setConfirmed] = useState<{ action: string; recordedAt: string; timeZone: string; id: string } | null>(null)
  const [name, setName] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [attempt,setAttempt] = useState<{ id: string; action: "in" | "out"; version: number; ruleId?: string | null; previousId?: string | null } | null>(null)
  const scan = useSWR(actorId && token ? ["clock-sign", actorId, token] : null, () => scanAttendanceSign({ token }), { revalidateOnFocus: false })
  const branch = scan.error ? undefined : scan.data?.data
  const enrollment = useSWR(branch ? ["clock-enrollment", actorId, branch.siteId] : null, () => myEnrollment(branch!.siteId))
  const history = useSWR(branch?.eligible ? ["clock-receipts", actorId, branch.siteId] : null, () => getAttendanceReceipts({ siteId: branch!.siteId }))

  async function submit(action: "enroll" | "punch") {
    if (!branch || lock.current) return
    lock.current = true; setBusy(true); setNotice(""); setConfirmed(null)
    try {
      if (action === "enroll") {
        const result = await enrollAtSign({ token, displayName: name })
        if (result.error) {setNotice("enrollError"); return}
        setNotice("enrollChecked")
      } else {
        if (!branch.eligible || !branch.nextAction) return
        const operation = attempt ?? { id: crypto.randomUUID(), action: branch.nextAction, version: branch.version, ruleId: branch.ruleId, previousId: branch.previousId }
        setAttempt(operation)
        let position: GeolocationPosition
        try { position = await readFix() } catch {setNotice("locationDenied"); return}
        const result = await punchAttendance({ token, version: operation.version, requestId: operation.id, action: operation.action,
          ruleId: operation.ruleId, previousId: operation.previousId, latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: position.coords.accuracy, capturedAt: new Date(position.timestamp).toISOString() })
        if (!result.data) {setNotice("punchFailed"); return}
        setConfirmed(result.data)
        await history.mutate()
      }
      await Promise.all([scan.mutate(), enrollment.mutate()]); setAttempt(null)
    } catch {setNotice("uncertain")}
    finally {lock.current = false; setBusy(false)}
  }

  if (!actorId) return <ClockCard titleKey="signIn"><ClockLogin /></ClockCard>
  return <ClockCard titleKey="title">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
      {accountLabel && <span className="min-w-0 break-all text-muted-foreground">{accountLabel}</span>}
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={async () => {
        try { const {error}=await createClient().auth.signOut({scope:'local'}); if(error)throw error;window.location.reload() } catch {setNotice('signOutError')}
      }}>{text('switch')}</Button>
    </div>
    {(notice || confirmed) && <p role="status" className="break-words rounded-md border bg-muted/40 p-3">{notice ? text(notice) : confirmed && text(`confirmed.${confirmed.action}`, {time: timestamp(confirmed.recordedAt, confirmed.timeZone), zone: confirmed.timeZone, id: confirmed.id})}</p>}
    {!token ? <MyAttendanceSites actorId={actorId} /> : scan.error || scan.data?.error || (scan.data && !branch) ? <p role="alert">{text('signError')}</p> : !branch ? <ClockSkeleton label={text('checkBranch')} shape="scan" /> : <>
      <header><p className="text-xs text-muted-foreground">{text('branch')}</p><h2 className="break-words text-lg font-semibold">{branch.branchName}</h2></header>
      {branch.eligible ? <>
        <p className="leading-relaxed text-muted-foreground">{text('privacy')}</p>
        <Button className="h-auto min-h-10 whitespace-normal" disabled={busy || !branch.nextAction} onClick={() => void submit("punch")}>{text(busy ? 'checking' : branch.nextAction ? `punch.${attempt?.action ?? branch.nextAction}` : 'punchUnavailable')}</Button>
        {attempt && !busy && <Button variant="outline" onClick={async () => {
          if (lock.current) return
          lock.current = true; setBusy(true)
          try {
            const [fresh, receipts] = await Promise.all([scan.mutate(), history.mutate()])
            if (!fresh?.data || !receipts?.data) throw new Error('Unavailable')
            setAttempt(null); setNotice('refreshed')
          } catch { setNotice('refreshError') }
          finally { lock.current = false; setBusy(false) }
        }}>{text('refresh')}</Button>}
        {branch.entryRule && <details><summary className="cursor-pointer font-medium">{text('policy')}</summary><p className="mt-2 text-muted-foreground">{text(`entry.${branch.entryRule}`)} {text(`exit.${branch.exitRule ?? 'same'}`)}</p></details>}
        <CorrectionRequest key={`${branch.siteId}:${branch.locationId}`} actorId={actorId} siteId={branch.siteId} locationId={branch.locationId} receipts={history.data?.data ?? []} historyState={history.data?.error || history.error ? 'error' : history.isLoading ? 'loading' : 'ready'} />
      </> : <>
        <p>{text('inactive')}</p>
        {!enrollment.error && enrollment.data?.data && <p>{text('enrollment')}: {stateLabel(enrollment.data.data.enrollmentState)}{enrollment.data.data.pendingReason && ['unclaimed','review','capacity','verification'].includes(enrollment.data.data.pendingReason) ? ` (${text(`reason.${enrollment.data.data.pendingReason}`)})` : ''}. {text('contact')}</p>}
        {enrollment.error || enrollment.data?.error ? <p role="alert">{text('loadEnrollmentError')}</p> : !enrollment.data ? <ClockSkeleton label={text('checkEnrollment')} /> : (!enrollment.data?.data || enrollment.data.data.enrollmentState === 'pending') && <form className="grid gap-2" onSubmit={e => {e.preventDefault(); void submit("enroll")}}>
          <Label htmlFor="clock-name">{text('yourName')}</Label><Input id="clock-name" value={name} maxLength={100} required onChange={e=>setName(e.target.value)} />
          <Button disabled={busy}>{text('enroll')}</Button>
        </form>}
      </>}
    </>}
    <footer className="border-t pt-3"><NavigationLink className="font-medium underline underline-offset-4" href="/clock/payslips">{text('slipsLink')}</NavigationLink></footer>
  </ClockCard>
}
