'use client'

import { useState } from 'react'
import { useDetailViewLeaveGuard } from '@/app/hooks/use-detail-view-leave-guard'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { amount, type ContractDetail, type Source } from '../model'
import { prepareAgreement } from './manage'
import { partiesFor } from './signature-layout'
import { paper } from '../paper'
import { defaultPlan, download, fieldTypes, initialParties, type Field, type Party, type Preparation } from './schema'

const selectClass='block w-full rounded-md border bg-background p-2'

export function PrepareForm({source,row,refresh,policy}:{source:Source;row:ContractDetail;refresh:()=>void;policy:{expiration:number;ordered:boolean;collection:boolean}}) {
  const [input,setInput]=useState<Preparation>({id:row.id,revision:row.revision,ordered:policy.ordered,days:policy.expiration,plan:defaultPlan,
    original:null,parties:partiesFor(row.recipients,row.signing_layout)})
  const [preview,setPreview]=useState<{receipt:string;digest:string}>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [invalidFile,setInvalidFile]=useState(false)
  const [dirty,setDirty]=useState(false)
  useDetailViewLeaveGuard({busy,dirty})
  const {plan,parties}=input
  const recurring=row.terms?.lines?.reduce((sum,l)=>sum+(l.recurring?l.quantity*l.price:0),0) || 0
  function change(next:Partial<Preparation>) {
    setDirty(true)
    setPreview(undefined);setError('');setInput(current=>({...current,...next}))
  }
  function update(index:number,party:Partial<Party>) {
    change({parties:parties.map((p,i)=>i===index?{...p,...party}:p)})
  }
  function field(i:number,j:number,value:Partial<Field>) {
    update(i,{fields:parties[i].fields.map((f,k)=>k===j?{...f,...value}:f)})
  }
  async function attach(file?:File) {
    change({original:null})
    setInvalidFile(!!file)
    if (!file) return
    if(file.type!=='application/pdf' || file.size>1600000) {setError('Choose a PDF up to 1.6 MB.');return}
    setBusy(true)
    try {
      const bytes=new Uint8Array(await file.arrayBuffer())
      let binary=''
      for(let n=0;n<bytes.length;n+=8192) binary+=String.fromCharCode(...bytes.subarray(n,n+8192))
      change({original:btoa(binary)})
      setInvalidFile(false)
    } catch {setError('Could not read this file.')} finally {setBusy(false)}
  }
  async function send(confirm:boolean) {
    if (source.demo || row.status!=='review' || row.progress || invalidFile || busy || (confirm && (!preview || !window.confirm('Freeze the reviewed revision, authorize these terms and send invitations?')))) return
    setBusy(true);setError('')
    try {
      const result=await prepareAgreement(source,input,confirm?preview?.receipt:undefined)
      if (!result.data) {setError(result.error || 'Preview unavailable.');return}
      if (result.data.sent) refresh()
      else if (result.data.document && result.data.receipt) {
        download(result.data.document,'for-review');setPreview({digest:result.data.digest,receipt:result.data.receipt})
      }
    } catch {setError('Result not confirmed. Check the current status before retrying.')} finally {setBusy(false)}
  }
  return <fieldset disabled={busy || source.demo} className="min-w-0 space-y-5 text-sm">
    <legend className="text-lg font-semibold">Review &amp; send</legend>
    <p className="text-muted-foreground">{source.demo ? 'Demo preview only. No invitations can be sent.' : 'Check each recipient and download the exact PDF. Invitations are sent only after you confirm.'}</p>
    <p>{paper[row.paper_size ?? 'A4'].label} · Uploaded pages retain their original dimensions.</p>
    <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
      <label>Optional original PDF · static pages only, up to 1.6 MB<Input type="file" accept="application/pdf" onChange={e=>attach(e.target.files?.[0])}/></label>
      <label>Invitation lifetime (days)<Input type="number" min={1} max={90} value={input.days} onChange={e=>change({days:Number(e.target.value)})}/></label>
      <label><input type="checkbox" checked={input.ordered} onChange={e=>change({ordered:e.target.checked})}/> Sign in listed order</label>
      <p>Approvers go first. Copy recipients only receive the completed agreement. Pending signers receive a reminder after two days.</p>
    </div>
    <p>Fields use percentages from the top-left. The first {Math.ceil(parties.length/6)} page(s) are execution sheets, followed by the uploaded PDF. Check the resulting file before sending.</p>
    {parties.map((p,i)=><section key={i} className="space-y-3 rounded-lg border bg-card p-4">
      <h3 className="font-semibold">{i+1}. {p.name}</h3>
      <div className="grid gap-3 sm:grid-cols-2"><label>Email<Input type="email" maxLength={254} value={p.email} onChange={e=>update(i,{email:e.target.value})}/></label>
        <label>Role<select className={selectClass} value={p.role} onChange={e=>update(i,{role:e.target.value as Party['role'],fields:e.target.value==='signer'?initialParties(row.recipients)[i].fields:[]})}>
          {['signer','approver','viewer','copy'].map(role=><option key={role}>{role}</option>)}
        </select></label></div>
      {p.fields.map((f,j)=><div key={j} className="grid items-end gap-2 grid-cols-3 md:grid-cols-7">
        <label>Field<select className={selectClass} value={f.type} onChange={e=>field(i,j,{type:e.target.value as Field['type']})}>{fieldTypes.map(type=><option key={type}>{type}</option>)}</select></label>
        {(['page','x','y','width','height'] as const).map(key=><label key={key}>{key}<Input type="number" min={key==='page'?1:0} max={100} value={f[key]} onChange={e=>field(i,j,{[key]:Number(e.target.value)})}/></label>)}
        <Button variant="ghost" size="sm" onClick={()=>update(i,{fields:p.fields.filter((_,k)=>k!==j)})}>Remove</Button>
      </div>)}
      {p.role==='signer' && <Button variant="outline" size="sm" disabled={p.fields.length>=12} onClick={()=>update(i,{fields:[...p.fields,
        {...initialParties(row.recipients)[i].fields[0],type:p.fields.length?'date':'signature',...(p.fields.length?{x:68,width:24}:{})}]})}>Add field</Button>}
    </section>)}
    {row.terms && <section className="space-y-3 rounded-lg border p-4">
      <h3 className="font-semibold">Commercial terms · {amount(row.terms)}</h3>
      <label><input type="checkbox" checked={plan.mode!=='none'} onChange={e=>change({plan:e.target.checked?{...defaultPlan,mode:row.quotation_id?'quote':'subscription'}:defaultPlan})}/> Authorize owner activation after all signatures</label>
      {plan.mode!=='none' && <div className="grid gap-3 sm:grid-cols-2">
        {(recurring>0 || row.subscription_id) && <label>Monthly periods<Input type="number" min={1} max={120} value={plan.months} onChange={e=>change({plan:{...plan,months:Number(e.target.value)}})}/></label>}
        {!recurring && row.quotation_id && <label>Initial invoice (%)<Input type="number" min={1} max={100} value={plan.deposit} onChange={e=>change({plan:{...plan,deposit:Number(e.target.value)}})}/></label>}
        <label>Payment terms (net days)<Input type="number" min={0} max={180} value={plan.net} onChange={e=>change({plan:{...plan,net:Number(e.target.value)}})}/></label>
        {row.quotation_id && policy.collection && <label>Payment links<select className={selectClass} value={plan.payer || ''} onChange={e=>change({plan:{...plan,payer:Number(e.target.value) || null}})}>
          <option value="">No immediate link</option>{parties.map((p,i)=>p.role==='signer' && <option value={i+1} key={i}>{p.name}</option>)}
        </select></label>}
        {row.quotation_id && <p>First invoice(s) · {amount({...row.terms,amount:row.terms.amount*plan.deposit/100})}. Term total · {amount({...row.terms,amount:row.terms.amount+recurring*(plan.months-1)})}.</p>}
      </div>}
    </section>}
    <div className="flex flex-wrap items-center gap-3"><Button disabled={invalidFile} variant="outline" onClick={()=>send(false)}>Download exact preview</Button>
      <Button disabled={!preview} onClick={()=>send(true)}>Confirm and send</Button></div>
    {preview && <p className="break-all text-xs">Reviewed SHA-256 · {preview.digest}</p>}
    {error && <p role="alert">{error}</p>}
  </fieldset>
}