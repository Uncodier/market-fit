"use client"

import { useRef, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { Alert, AlertDescription } from "@/app/components/ui/alert"
import { CustomSelect } from "@/app/components/ui/custom-select"
import { useLocalization } from "@/app/context/LocalizationContext"
import { createClient } from "@/lib/supabase/client"

export function ClockLogin() {
  const router = useRouter()
  const { t } = useLocalization()
  const text = (key: string) => t(`workforce.shell.login.${key}`)
  const sms = process.env.NEXT_PUBLIC_ATTENDANCE_SMS_ENABLED === "true"
  const whatsapp = process.env.NEXT_PUBLIC_ATTENDANCE_WHATSAPP_ENABLED === "true"
  const [channel, setChannel] = useState<"email" | "sms" | "whatsapp">("email")
  const [identity, setIdentity] = useState("")
  const [sentTo, setSentTo] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")

  const lock = useRef(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current) return
    lock.current = true
    setBusy(true); setMessage("")
    try {
      const auth = createClient().auth
      if (!sentTo) {
        const address = identity.trim()
        const { error } = channel === "email"
          ? await auth.signInWithOtp({ email: address, options: { shouldCreateUser: true } })
          : await auth.signInWithOtp({ phone: address, options: { shouldCreateUser: true, channel } })
        if (error) throw error
        setSentTo(address); setMessage("sent")
      } else {
        const { error, data } = channel === "email"
          ? await auth.verifyOtp({ email: sentTo, token: code.trim(), type: "email" })
          : await auth.verifyOtp({ phone: sentTo, token: code.trim(), type: "sms" })
        if (error || !data?.user) throw new Error("Verification failed")
        setCode(""); router.refresh()
      }
    } catch { setMessage("error") }
    finally { lock.current = false; setBusy(false) }
  }

  return <form className="grid gap-4" aria-busy={busy} onSubmit={submit}>
    <p className="text-sm leading-relaxed text-muted-foreground">{text('description')}</p>
    {!sentTo ? <>
      {(sms || whatsapp) && <div className="space-y-2"><Label htmlFor="clock-channel">{text('channel')}</Label>
      <CustomSelect id="clock-channel" disabled={busy} className="appearance-none" value={channel} onChange={e => {setChannel(e.target.value as typeof channel); setIdentity("")}}>
        <option value="email">{text('emailChannel')}</option>
        {sms && <option value="sms">SMS</option>}
        {whatsapp && <option value="whatsapp">WhatsApp</option>}
      </CustomSelect></div>}
      <div className="space-y-2"><Label htmlFor="clock-identity">{text(channel === 'email' ? 'email' : 'phone')}</Label>
      <Input id="clock-identity" required type={channel === "email" ? "email" : "tel"} autoComplete={channel === "email" ? "email" : "tel"}
        pattern={channel === "email" ? undefined : "\\+[1-9][0-9]{7,14}"} disabled={busy} value={identity} onChange={e => setIdentity(e.target.value)} /></div>
    </> : <>
      <div className="space-y-2"><Label htmlFor="clock-code">{text('code')}</Label>
      <Input id="clock-code" disabled={busy} required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6,10}" value={code} onChange={e => setCode(e.target.value)} />
      </div>
    </>}
    {message && <Alert variant={message === 'error' ? 'destructive' : 'default'} role={message === 'error' ? 'alert' : 'status'}><AlertDescription>{text(message)}</AlertDescription></Alert>}
    <Button disabled={busy} type="submit">{text(sentTo ? 'verify' : 'send')}</Button>
    {sentTo && <Button type="button" variant="ghost" disabled={busy} onClick={() => {setSentTo(""); setCode(""); setMessage("")}}>{text('change')}</Button>}
  </form>
}