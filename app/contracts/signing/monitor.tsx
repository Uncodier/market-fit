'use client'

import { useState } from 'react'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Button } from '@/app/components/ui/button'
import { Read } from '../workspace'
import { RecipientTable } from '../recipients'
import { amount, type ContractDetail, type Scope } from '../model'
import { manage } from './manage'
import { download, type Envelope } from './schema'

export function Monitor({source,row,envelope,refresh}:{source:Scope;row:ContractDetail;envelope:Envelope;refresh:()=>void}) {
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const ref={id:row.id,revision:envelope.revision}
  async function act(op:Parameters<typeof manage>[1]['op'],position?:number) {
    if (busy || (['remind','void','activate','milestone'].includes(op) && !window.confirm(`Confirm ${op} for this exact revision?`))) return
    setBusy(true);setError('')
    try {
      const result=await manage(source,{...ref,op,position})
      if (!result.data) setError(result.error || 'Unavailable')
      else if (result.data.file) download(result.data.file,op)
      else refresh()
    } catch {setError('Check status before retrying.')} finally {setBusy(false)}
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
    <h2 className="font-semibold">Signing · {envelope.state} · Revision {envelope.revision}</h2>
    <p className="break-all text-xs">Reviewed SHA-256 · {envelope.digest}</p>
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={refresh}>Refresh status</Button>
      {envelope.original && <Button size="sm" variant="outline" onClick={()=>act('original')}>Original PDF</Button>}
      <Button size="sm" variant="outline" onClick={()=>act('document')}>Sent PDF</Button>
      {envelope.final && <Button size="sm" onClick={()=>act('final')}>Signed PDF and certificate</Button>}
      {['sent','waiting'].includes(envelope.state) && <Button size="sm" variant="destructive" onClick={()=>act('void')}>Void invitations</Button>}
    </div>
    <RecipientTable row={row} directory={{envelope,employees:[],leads:[],suppliers:[]}} remind={position=>act('remind',position)}/>
    {envelope.state==='signed' && !envelope.final && <p>Signatures complete. Preparing final copy.</p>}
    {envelope.activation!=='none' && <section className="space-y-2 border-t pt-4">
      <h3>Commercial activation · {envelope.activation}</h3>
      {envelope.final && envelope.activation==='pending' && <Button onClick={()=>act('activate')}>{row.quotation_id?'Issue or link invoices and plans':'Renew linked subscription'}</Button>}
      {envelope.activation==='deposit' && <Button onClick={()=>act('milestone')}>Confirm delivery and invoice remaining balance</Button>}
      <Read load={()=>manage(source,{...ref,op:'invoices'})}>{data=><>{data.invoices?.map(i=><div key={i.id} className="flex gap-4">
        <NavigationLink className="underline" href={`/sales/${i.id}`}>Invoice · {amount({amount:i.amount,currency:i.currency})} · {i.status} · Due {amount({amount:i.due,currency:i.currency})}</NavigationLink>
        {i.subscription && <NavigationLink className="underline" href={`/subscriptions/${i.subscription}`}>Plan</NavigationLink>}
      </div>)}</>}</Read>
    </section>}
    <details><summary>Signing activity</summary>{envelope.events.map((event,i)=><p key={i} className="break-words py-1">{event.at} · {event.event} {event.party && `· Recipient ${event.party}`} {event.note}</p>)}</details>
    {error && <p role="alert">{error}</p>}
  </fieldset>
}