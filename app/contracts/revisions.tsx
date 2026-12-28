'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/app/components/ui/button'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Comparison } from './author/diff'
import { followup, previousText } from './actions'
import { manage } from './signing/manage'
import { Monitor } from './signing/monitor'
import { Read } from './workspace'
import type { ContractDetail, Scope } from './model'

export function Revisions({source,row}:{source:Scope;row:ContractDetail}) {
  const [prior,setPrior]=useState(0)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const router=useRouter()
  async function create(kind:'renewal'|'amendment'|'duplicate') {
    if (busy || !window.confirm(`Create a separate ${kind} draft without invitations or signatures?`)) return
    setBusy(true)
    try {
      const result=await followup(source,row.id,row.revision,kind,kind==='renewal'?row.subscription_id:null)
      if (result.data) router.push(`/contracts/${result.data}`)
      else setError('Check the current version and commercial source before retrying.')
    } catch {setError('Check the list for the new draft before trying again.')} finally {setBusy(false)}
  }
  return <section className="space-y-4 py-4">
    {row.predecessor && <NavigationLink href={`/contracts/${row.predecessor}`} className="underline">Original agreement · {row.relation}</NavigationLink>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} variant="outline" onClick={()=>create('duplicate')}>Duplicate</Button>
      {row.progress?.state==='signed' && <><Button disabled={busy} onClick={()=>create('renewal')}>Renew</Button>
        <Button disabled={busy} onClick={()=>create('amendment')}>Create amendment</Button></>}
    </div>
    {error && <p role="alert">{error}</p>}
    {row.revision>1 && <label>Compare draft text with <select className="rounded border bg-background p-2" value={prior} onChange={e=>setPrior(Number(e.target.value))}>
      <option value={0}>Select revision</option>{row.versions.slice(1).map(v=><option key={v.revision} value={v.revision}>Revision {v.revision}</option>)}
    </select></label>}
    {!!prior && <Read key={prior} load={()=>previousText(source,row.id,prior)}>{data=><>
      <Comparison before={data.body} after={row.body}/>
      <Read load={()=>manage(source,{id:row.id,revision:prior,op:'status'})}>
        {result=>result.envelope?<Monitor row={row} envelope={result.envelope} source={source} refresh={()=>setPrior(0)}/>:null}
      </Read></>}</Read>}
  </section>
}