'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { submitApplication, type ApplicationState, type ApplicationTarget } from './actions'

export function ApplicationForm({ target, notice }: { target: ApplicationTarget; notice: string }) {
  const talent = target.job === null
  const [request] = useState(target.request)
  const [sent,setSent]=useState(false)
  const code=useRef<string|undefined>(undefined)
  const [receipt,setReceipt]=useState<string>()
  const [state, setState] = useState<ApplicationState>('ready')
  const [pending, start] = useTransition()

  if (state === 'received') return <div role="status" className="rounded-xl border p-6">
    <h2 className="text-xl font-semibold">Thank you</h2>
    <p>{talent ? 'Your interest has been received.' : 'Your application has been received.'}</p>
    {receipt && <section className="mt-5 space-y-3 text-sm">
      <p>Keep this private code to withdraw future contact permission within 30 days. It is shown only here.</p>
      <code className="block select-all break-all rounded-md bg-muted p-3">{receipt}</code>
      <Link prefetch={false} className="underline" href={`/jobs/${target.slug}/privacy`}>Manage future contact</Link>
    </section>}
  </div>

  return <form method="post" onSubmit={event => {
    event.preventDefault()
    if (pending) return
    const fields = new FormData(event.currentTarget)
    if (fields.has('consent')) code.current ??= Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('')
    const withdrawal=fields.has('consent')?code.current:undefined
    setSent(true)
    start(async () => {
      try {
        const outcome=await submitApplication({ ...target, request, withdrawal }, state, fields)
        if (outcome==='received') setReceipt(withdrawal)
        setState(outcome)
        if (outcome==='invalid') setSent(false)
      }
      catch { setState('unavailable') }
    })
  }} aria-busy={pending} className="space-y-6">
    <ApplicationFields talent={talent} notice={notice} pending={pending} locked={sent}/>
    {!pending && state === 'invalid' && <p role="alert" className="text-sm text-destructive">
      Check your name, email and resume, then confirm the required boxes.
    </p>}
    {!pending && state === 'unavailable' && <p role="alert" className="text-sm text-destructive">
      We couldn’t confirm receipt. Retry the same submission. To change the information or withdraw consent, contact the employer using the privacy notice.
    </p>}
    <Button type="submit" disabled={pending}>
      {pending ? 'Sending…' : talent ? 'Submit interest' : 'Submit application'}
    </Button>
  </form>
}

export function ApplicationPreview({talent,notice}:{talent:boolean;notice:string}) {
  return <div className="space-y-6">
    <p className="text-sm text-muted-foreground">Preview only. This form does not accept submissions.</p>
    <ApplicationFields talent={talent} notice={notice} pending={false} locked disabled/>
    <Button type="button" disabled>{talent?'Submit interest':'Submit application'}</Button>
  </div>
}

// Controlled values survive a failed action but are discarded with the fields on success.
function ApplicationFields({ talent, notice, pending, locked, disabled }: { talent: boolean; notice: string; pending: boolean; locked:boolean; disabled?:boolean }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [resume, setResume] = useState('')
  const [ack, setAck] = useState(false)
  const [consent, setConsent] = useState(false)

  return <fieldset disabled={disabled || pending} className="min-w-0 space-y-6 text-sm">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="space-y-2 font-medium">Full name
        <Input name="name" autoComplete="name" required maxLength={120}
          readOnly={locked} value={name} onChange={event => setName(event.target.value)} />
      </label>
      <label className="space-y-2 font-medium">Email address
        <Input name="email" type="email" autoComplete="email" required maxLength={254}
          readOnly={locked} value={email} onChange={event => setEmail(event.target.value)} />
      </label>
    </div>
    <div className="space-y-2">
      <label htmlFor="resume" className="font-medium">Resume</label>
      <p id="resume-help" className="text-muted-foreground">
        Paste plain text only, up to 6,000 characters. Leave out sensitive details such as ID numbers.
      </p>
      <Textarea id="resume" name="resume" required rows={10} maxLength={6000} aria-describedby="resume-help"
        readOnly={locked} value={resume} onChange={event => setResume(event.target.value)} />
      <p className="text-right text-muted-foreground">{resume.length} / 6,000</p>
    </div>
    <section className="space-y-2 rounded-xl bg-muted p-5">
      <h2 className="font-semibold">Privacy notice</h2>
      <p className="whitespace-pre-wrap leading-relaxed">{notice}</p>
    </section>
    <label className="flex items-start gap-3">
      <input type="checkbox" className="mt-1" name="ack" required checked={ack} aria-disabled={locked} onChange={event => {if (!locked) setAck(event.target.checked)}} />
      I have read the privacy notice. (Required)
    </label>
    <label className="flex items-start gap-3">
      <input type="checkbox" className="mt-1" name="consent" required={talent} checked={consent} aria-disabled={locked} onChange={event => {if (!locked) setConsent(event.target.checked)}} />
      I agree to be contacted about future opportunities. {talent ? '(Required)' : '(Optional)'}
    </label>
  </fieldset>
}