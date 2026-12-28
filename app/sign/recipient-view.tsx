'use client'

import { Button } from '@/app/components/ui/button'
import { ArrowRight, CheckCircle2, PenTool } from '@/app/components/ui/icons'
import { Progress } from '@/app/components/ui/progress'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { SignaturePad } from '@/app/visits/components/SignaturePad'
import type { Decision, Recipient } from '@/app/contracts/signing/schema'

type Session={
  busy:boolean;draw:boolean;answers:string[];reviewed:boolean;consent:boolean;note:string
  setDraw:(value:boolean)=>void;setConsent:(value:boolean)=>void;setNote:(value:string)=>void
  update:(index:number,value:string)=>void;decide:(op:Decision['op'])=>void
}

export async function goToField(index:number|'start') {
  const element=document.getElementById(`signing-field-${index}`)
  if (!element) return
  if (document.fullscreenElement && !document.fullscreenElement.contains(element)) {
    try {await document.exitFullscreen()} catch {return}
  }
  const modal=document.querySelector<HTMLDialogElement>('dialog[data-document-viewer][open]')
  if (modal) {
    modal.close()
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  }
  element.scrollIntoView?.({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  const input=element.querySelector<HTMLInputElement>('input:enabled')
  const target=input || element
  target.focus({preventScroll:true})
}

// Only the verified invitation can supply a decision handler. A preview has none.
export function RecipientFields({row,session}:{row:Pick<Recipient,'role'|'accepted'|'final'|'fields'|'consent'>;session?:Session}) {
  if (row.accepted || row.final || !['signer','approver'].includes(row.role)) return <p className="flex items-start gap-2 text-sm">
    <CheckCircle2 className="size-5 text-emerald-600"/>There are no more actions required from you.</p>
  const complete=row.fields.map((f,i)=>f.type==='date' || !!session?.answers[i]?.trim())
  const done=complete.filter(Boolean).length
  const count=row.fields.length
  const next=complete.indexOf(false)
  const guidedPreview=!session && count>0
  return <div className="space-y-4 text-sm">
    <div id="signing-field-start" tabIndex={-1} className="scroll-mt-24 space-y-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {guidedPreview ? <h2 className="border-t pt-4 font-semibold">Review &amp; sign</h2> : <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{count?'Required fields':'Review & approve'}</h2>
        {!!count && <span className="text-xs tabular-nums text-muted-foreground">{done} of {count} complete</span>}
      </div>
      {!!count && <Progress aria-label="Required fields completed" value={100*done/count} className="h-1.5"/>}
      <p className="text-xs leading-relaxed text-muted-foreground">{!session?'Preview only. Fields, signatures and payments are disabled.':
        !session.reviewed?'Download and review the agreement before confirming your consent.':next<0?'Review your details and confirm your consent.':'Complete each highlighted field to continue.'}</p>
      </>}
    </div>
    {session && count>1 && next>=0 && <Button variant="outline" size="sm" className="w-full" onClick={()=>goToField(next)}>
      Next required field<ArrowRight className="ml-2 size-4"/></Button>}
    <fieldset disabled={!session || session.busy} className="min-w-0 space-y-4">
    {row.fields.map((f,i)=>guidedPreview && f.type!=='signature' ? null : <div key={i} tabIndex={-1} id={`signing-field-${i}`}
      className="scroll-mt-24 space-y-2 rounded-lg border bg-muted/30 p-3 outline-none focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium capitalize">
          {complete[i]?<CheckCircle2 className="size-4 text-emerald-600"/>:f.type==='signature'?<PenTool className="size-4"/>:null}{f.type}
        </span>
        <span className="text-xs text-muted-foreground">Page {f.page}</span>
      </div>
      {f.type==='signature' && session?.draw ? <SignaturePad disabled={session.busy} onChange={v=>session.update(i,v || '')}/> : f.type==='date' ? 'Recorded automatically (UTC)' :
        f.type==='checkbox' ? <label><input type="checkbox" checked={session?.answers[i]==='Yes'} onChange={e=>session?.update(i,e.target.checked?'Yes':'')}/> Yes</label> :
        <Input aria-label={`${f.type} ${i+1}`} placeholder={f.type==='signature'?'Type your full name':`Enter ${f.type}`} maxLength={100} value={session?.answers[i] || ''} onChange={e=>session?.update(i,e.target.value)}/>}
    </div>)}
    {row.role==='signer' && <label className="flex items-start gap-2 text-xs"><input className="mt-0.5" type="checkbox" checked={session?.draw ?? false} onChange={e=>session?.setDraw(e.target.checked)}/>Draw instead of typing signatures</label>}
    <label className="flex items-start gap-2 border-t pt-4 text-xs leading-relaxed"><input className="mt-1" type="checkbox" checked={session?.consent ?? false} disabled={!session?.reviewed} onChange={e=>session?.setConsent(e.target.checked)}/>{row.consent}</label>
    <Button className="w-full" disabled={!session?.reviewed || !session.consent || done!==count} onClick={()=>session?.decide('accept')}>{row.role==='approver'?'Approve agreement':'Sign agreement'}</Button>
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer py-1 font-medium">Other actions</summary>
      <Textarea className="my-3" aria-label="Reason for changes or decline" value={session?.note ?? ''} onChange={e=>session?.setNote(e.target.value)} maxLength={500} placeholder="Optional reason for changes or decline"/>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>session?.decide('changes')}>Request changes</Button>
        <Button size="sm" variant="ghost" onClick={()=>session?.decide('declined')}>Decline</Button></div>
    </details>
    </fieldset>
  </div>
}