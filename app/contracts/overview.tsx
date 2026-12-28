'use client'

import {useState} from 'react'
import {Button} from '@/app/components/ui/button'
import {Input} from '@/app/components/ui/input'
import {NavigationLink} from '@/app/components/navigation/NavigationLink'
import {contractSettings,contractSummary} from './actions'
import {amount,type Scope} from './model'
import {Read} from './workspace'

function Settings({scope,initial}:{scope:Scope;initial:{expiration:number;ordered:boolean;collection:boolean}}) {
  const [policy,setPolicy]=useState(initial)
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  async function save() {
    setBusy(true)
    try {const response=await contractSettings(scope,policy);setMessage(response.error || 'Saved.')}
    catch {setMessage('Settings not confirmed. Reload before retrying.')} finally {setBusy(false)}
  }
  return <fieldset className="grid gap-3 rounded-lg border p-4" disabled={busy}>
    <legend className="font-medium">Contract settings · owner only</legend>
    <label>Default expiration (days)<Input type="number" min={1} max={90} value={policy.expiration} onChange={e=>setPolicy({...policy,expiration:Number(e.target.value)})}/></label>
    <label><input type="checkbox" checked={policy.ordered} onChange={e=>setPolicy({...policy,ordered:e.target.checked})}/> Sequential signatures by default</label>
    <label><input type="checkbox" checked={policy.collection} onChange={e=>setPolicy({...policy,collection:e.target.checked})}/> Allow post-signature invoice links</label>
    <p>Disabling links blocks new payment prompts. Revoke already issued invoice links separately in Sales.</p>
    <Button variant="outline" onClick={save}>Save settings</Button><span role="status">{message}</span>
  </fieldset>
}

export function Overview({scope}:{scope:Scope}) {
  const [open,setOpen]=useState(false)
  const [month,setMonth]=useState(()=>new Date().toISOString().slice(0,7))
  return <div className="px-4 text-sm md:px-8">
    <Button variant="ghost" size="sm" aria-expanded={open} onClick={()=>setOpen(!open)}>Calendar, reports & settings</Button>
    {open && <div className="grid items-start gap-5 py-4 md:grid-cols-[1fr_19rem]">
      <section className="space-y-3"><label>Calendar month (UTC)<Input className="max-w-48" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
        {month && <Read key={month} load={()=>contractSummary(scope,`${month}-01`)}>{data=><>
          {data.calendar.map(entry=><NavigationLink key={entry.id+entry.kind} className="block underline" href={`/contracts/${entry.id}`}>{entry.day} · {entry.kind} · {entry.title}</NavigationLink>)}
          <p>{data.calendar.length===100?'Showing the first 100 events.':!data.calendar.length?'No reminders or invitation expirations this month.':''}</p>
          <h2 className="font-medium">All agreements · {data.count}</h2>
          <p>{data.completed} signed of {data.sent} sent · Average completion: {data.average_hours ?? '—'} hours</p>
          {data.financial.map(f=><p key={f.currency}>{f.currency} · Invoiced {amount({currency:f.currency,amount:f.invoiced})} · Settled {amount({currency:f.currency,amount:f.settled})} · Outstanding {amount({currency:f.currency,amount:f.outstanding})}</p>)}
          <p className="text-muted-foreground">Linked, non-cancelled invoices only. Not a revenue recognition report.</p>
        </>}</Read>}
      </section>
      <Read load={()=>contractSettings(scope)}>{initial=><Settings scope={scope} initial={initial}/>}</Read>
    </div>}
  </div>
}