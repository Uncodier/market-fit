'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Download, FileText, Mail } from '@/app/components/ui/icons'
import { Card } from '@/app/components/ui/card'
import { Badge } from '@/app/components/ui/badge'
import { goToField, RecipientFields } from './recipient-view'
import { SigningShell } from './signing-shell'
import { PublicDocumentPaymentAction } from '@/app/documents/components/PublicDocumentPaymentAction'
import { amount } from '@/app/contracts/model'
import { download, token, type Decision, type Recipient, type Invoice } from '@/app/contracts/signing/schema'
import { requestCode, verifyCode, inspect, respond, signedCopy } from './actions'

export function Invitation() {
  const router=useRouter()
  const invitation=useRef('')
  const session=useRef('')
  const [code,setCode]=useState('')
  const [sent,setSent]=useState(false)
  const [row,setRow]=useState<Recipient & {invoices:Invoice[]}>()
  const [reviewed,setReviewed]=useState(false)
  const [consent,setConsent]=useState(false)
  const [answers,setAnswers]=useState<string[]>([])
  const [draw,setDraw]=useState(false)
  const [note,setNote]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [finished,setFinished]=useState(false)
  useEffect(()=>{
    if (!invitation.current) invitation.current=window.location.hash.slice(1)
    window.history.replaceState(null,'','/sign')
    if (!token.safeParse(invitation.current).success) setMessage('Open the private link from your latest invitation.')
  },[])
  async function run(task:()=>Promise<void>) {
    if (busy) return
    setBusy(true);setMessage('')
    try {await task()} catch {setMessage('Connection interrupted. Check your agreement before trying again.')} finally {setBusy(false)}
  }
  async function load() {
    const result=await inspect(session.current)
    if (!result.data) {setRow(undefined);setMessage(result.error);return}
    setRow(result.data);setAnswers(result.data.fields.map(()=>''));setConsent(false)
  }
  async function verify() {
    const result=await verifyCode(invitation.current,code)
    if (!result.data) {setMessage(result.error || 'Verification failed.');return}
    session.current=result.data;setCode('');await load()
  }
  async function decide(op:Decision['op']) {
    if (!row || !window.confirm(op==='accept' ? 'Confirm your electronic acceptance of this exact document?' : 'Stop signing and notify the sender?')) return
    const result=await respond(session.current,{op,consent,digest:row.digest,answers,note})
    if (result.error) {setMessage(result.error);return}
    if (op!=='accept') {setRow(undefined);setFinished(true);setMessage(op==='changes'?'Changes requested.':'Agreement declined.');return}
    setMessage('Your acceptance has been recorded. A private completion link will be emailed once all signatures are complete.')
    await load()
  }
  const update=(index:number,value:string)=>setAnswers(old=>old.map((a,i)=>i===index?value:a))
  const pending=row && !row.accepted && !row.final && ['signer','approver'].includes(row.role)
  const document=row && <Card className="space-y-6 rounded-xl p-5 sm:p-8">
    <div className="flex items-center gap-3">
      <FileText className="size-8"/>
      <div className="min-w-0 flex-1"><h2 className="break-words text-lg font-semibold">{row.title}</h2><p className="text-xs text-muted-foreground">PDF document</p></div>
      <Badge variant="secondary" className="capitalize">{row.state}</Badge>
    </div>
    <div className="space-y-4 rounded-lg border bg-muted/40 p-5">
      <h3 className="font-semibold">Review your agreement</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">Download the exact PDF sent to you. Read all pages and attachments before signing.</p>
      <Button variant={reviewed?'outline':'default'} onClick={()=>{download(row.document,'review');setReviewed(true)}}>
        <Download className="mr-2 size-4"/>Download reviewed PDF
      </Button>
    </div>
    <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Document fingerprint</summary>
      <p className="mt-2 break-all">SHA-256 · {row.digest}</p>
    </details>
  </Card>
  return <SigningShell title={row?.title || 'Private agreement'} recipient={row} document={document}
    action={pending && reviewed && <Button size="sm" disabled={busy} onClick={()=>goToField('start')}>Continue</Button>}>
    {!row && !finished && <section className="space-y-4">
      <Mail className="size-7"/>
      <h2 className="text-xl font-semibold">Verify your email</h2>
      <p className="text-sm leading-relaxed text-muted-foreground">Verify the email address that received this invitation. Opening the document does not sign it.</p>
      <Button className="w-full" disabled={busy} onClick={()=>run(async()=>{
        if (await requestCode(invitation.current)) {setSent(true);setMessage('Enter the code from your email within 10 minutes.')}
        else setMessage('Unable to send a code. Wait one minute and check your latest invitation.')
      })}>{sent?'Resend code':'Email verification code'}</Button>
      {sent && <><Input inputMode="numeric" autoComplete="one-time-code" aria-label="Verification code" maxLength={8} value={code} onChange={e=>setCode(e.target.value)}/>
        <Button disabled={busy || code.length!==8} onClick={()=>run(verify)}>Verify and open</Button></>}
    </section>}
    {row && <>
      {row.final && <Button className="w-full whitespace-normal" disabled={busy} onClick={()=>run(async()=>{
        const file=await signedCopy(session.current); if (file) download(file,'signed');else setMessage('Reopen your completion email to download.')
      })}>Download signed PDF and certificate</Button>}
      {row.payer && row.invoices.map(i=>i.link && token.safeParse(i.link).success && <PublicDocumentPaymentAction key={i.id}
        title={`Outstanding · ${amount({currency:i.currency,amount:i.due})}`} description="Payment is separate from your signature. Review the invoice before paying."
        buttonLabel="View invoice and pay" processing={false} onCheckout={()=>router.push(`/i/${i.link}`)}/>)}
      <RecipientFields row={row} session={{busy,draw,answers,reviewed,consent,note,update,setConsent,setNote,
        setDraw:value=>{setDraw(value);setAnswers(old=>old.map((answer,i)=>row.fields[i].type==='signature'?'':answer))},decide:op=>run(()=>decide(op))}}/>
      <Button variant="ghost" disabled={busy} onClick={()=>run(load)}>Refresh status</Button>
    </>}
    <p className="text-sm empty:hidden" role="status">{busy?'Processing…':message}</p>
  </SigningShell>
}