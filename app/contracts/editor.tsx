'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useDetailViewLeaveGuard } from '@/app/hooks/use-detail-view-leave-guard'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Input } from '@/app/components/ui/input'
import { Button } from '@/app/components/ui/button'
import { Send } from '@/app/components/ui/icons'
import { Textarea } from '@/app/components/ui/textarea'
import { RelationSelect, type RelationSelectValue } from '@/app/components/ui/relation-select'
import { contractCustomers, contractPlans, saveContract } from './actions'
import { amount, reviewIssues, templates, type ContractDetail, type Draft, type Scope } from './model'
import { AuthorPanel } from './author/panel'
import type { Item } from './author/schema'
import { compose } from './author/composition'
import type { Layout } from './signing/signature-layout'
import { FillVariables } from './templates/fill'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { PaperSelect } from './paper-select'
import type { PaperSize } from './paper'

type Option = { id:string; label:string }
type Props = {
  template?:Item
  sending?:boolean; openReview?:(revision:number)=>void
  source:Scope; row?: ContractDetail; refresh?: () => void
  origin?: { name:string; lead?:string; plan?:string; deal?:string }
  quote?: { id:string; lead_id:string; customer:string; deal_id:string|null; amount:number; currency:string }
}

function Customer({ source, onChange, deal }: { source:Scope; onChange:(id:string) => void; deal?:string }) {
  const [query,setQuery] = useState('')
  const [value,setValue] = useState<RelationSelectValue>(null)
  const [options,setOptions] = useState<Option[]>([])
  const [error,setError] = useState('')
  useEffect(() => {
    let active = true
    const timer = setTimeout(async () => {
      const result = await contractCustomers(source,query,deal).catch(() => null)
      if (active) {
        setOptions(result?.data || [])
        setError(result?.data ? '' : 'Unable to load customers.')
      }
    },200)
    return () => { active=false; clearTimeout(timer) }
  },[query,source,deal])
  return <div><RelationSelect options={options} label="Customer" placeholder="Search customers" allowCreate={false} filterOptions={false}
    value={value} onSearchChange={setQuery} onInputValueChange={() => { if (value) {setValue(null); onChange('')} }}
    onValueChange={next => {setValue(next); onChange(next?.mode === 'existing' ? next.id : '')}}/>
    {error && <p role="alert">{error}</p>}</div>
}

function Plan({ source, lead, plan, select }: { source:Scope; lead:string; plan:string; select:(id:string) => void }) {
  const [options,setOptions] = useState<Option[]>()
  const [failed,setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void contractPlans(source,lead).then(result => {
      if (active) { setOptions(result.data); setFailed(!!result.error) }
    }).catch(() => { if (active) setFailed(true) })
    return () => { active=false }
  },[lead,source])
  const current = options?.find(row => row.id === plan)
  return failed ? <p role="alert">Subscription lookup unavailable.</p> : <RelationSelect options={options || []}
    label="Link existing subscription (optional)" placeholder="Signature only" allowCreate={false} clearable disabled={!options}
    value={current ? { mode:'existing', ...current } : null} onInputValueChange={() => select('')} onValueChange={v => select(v?.mode === 'existing' ? v.id : '')}/>
}

export function ContractEditor({ source, row, quote, origin, refresh, template, sending, openReview }: Props) {
  const router = useRouter()
  const access=useScreenAccess()
  const mounted = useRef(true)
  useEffect(() => { mounted.current=true; return () => { mounted.current=false } },[])
  const [title,setTitle] = useState(row?.title ?? template?.title ?? (quote ? `Services agreement · ${quote.customer}` : ''))
  const [body,setBody] = useState(()=>row?.body ?? (template ? compose(template) : quote ? templates.service : ''))
  const [layout,setLayout]=useState<Layout>(row?.signing_layout ?? template?.signing_layout ?? [])
  const [names,setNames] = useState(row?.recipients.join('\n') || '')
  const [size,setSize] = useState<PaperSize>(row?.paper_size ?? template?.paper_size ?? 'A4')
  const [renewal,setRenewal] = useState(row?.renewal || '')
  const [lead,setLead] = useState(row?.lead_id ?? quote?.lead_id ?? origin?.lead ?? '')
  const [plan,setPlan] = useState(row?.subscription_id || origin?.plan || '')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  useDetailViewLeaveGuard({
    busy,
    dirty: !!row && (size !== (row.paper_size ?? 'A4') || title !== row.title || body !== row.body || names !== row.recipients.join('\n') || renewal !== (row.renewal || '') || JSON.stringify(layout)!==JSON.stringify(row.signing_layout ?? [])),
  })
  const recipients=names.split('\n').map(s=>s.trim()).filter(Boolean)
  const issues=reviewIssues({body,recipients,signing_layout:layout})
  async function save(status: Draft['status'],send=false) {
    if (busy) return
    if (status==='review' && issues.length) return setError(issues.join(' '))
    setBusy(true); setError('')
    try {
      const result = await saveContract(source, { id:row?.id ?? null, revision:row?.revision ?? 0, title, body, status, paper_size:size,
        recipients, signing_layout:layout, renewal:renewal || null, lead_id:lead,
        quotation_id:row?.quotation_id ?? quote?.id ?? null, deal_id:row?.deal_id ?? quote?.deal_id ?? origin?.deal ?? null, subscription_id:plan || null })
      if (!mounted.current) return
      if (!result.data) { setError(result.error || 'Unable to save.'); setBusy(false); return }
      if (send && openReview) openReview(result.data.revision)
      else if (refresh) refresh()
      else router.replace(`/contracts/${result.data.id}`)
    } catch {
      setError('Save not confirmed. Check the collection before retrying.'); setBusy(false)
    }
  }
  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-8">
    <div className="flex items-center justify-between"><h1 className="text-xl font-semibold">{row ? `Edit revision ${row.revision}` : 'New contract'}</h1>
      {refresh ? <Button variant="ghost" onClick={refresh} disabled={busy}>Cancel</Button> : <NavigationLink href="/contracts">Cancel</NavigationLink>}</div>
    {sending && <div role="status" className="rounded-lg border bg-muted/40 p-4 text-sm">
      <h2 className="font-medium">{issues.length?'Before sending':'Ready for review'}</h2>
      {issues.length ? <ul className="mt-1 list-disc pl-5">{issues.map(issue=><li key={issue}>{issue}</li>)}</ul>
        : <p>Choose Send contract to check the recipient emails and PDF.</p>}
    </div>}
    <fieldset disabled={busy} className="grid min-w-0 gap-6 text-sm md:grid-cols-[1fr_18rem]">
      <div className="space-y-4">
        <label className="block space-y-2">Agreement title<Input value={title} maxLength={160} onChange={e => setTitle(e.target.value)}/></label>
        {!body && <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => setBody(templates.nda)}>Use NDA outline</Button>
          <Button variant="outline" size="sm" onClick={() => setBody(templates.service)}>Use services outline</Button></div>}
        <label className="block space-y-2">Document<Textarea className="min-h-96 p-5 leading-relaxed" maxLength={30000} value={body} onChange={e => setBody(e.target.value)}/></label>
        <AuthorPanel source={source} body={body} onChange={setBody} onPaperChange={setSize} onLayoutChange={setLayout}
          hideLibrary={access.blockedScreens?.includes('contractTemplates')} disabled={busy} quoteId={row?.quotation_id || quote?.id}/>
        {!access.blockedScreens?.includes('contractTemplates') && body.includes('{{') && <FillVariables key={`${lead}:${plan}`} source={source} row={row} lead={lead} plan={plan}
          deal={row?.deal_id ?? quote?.deal_id ?? origin?.deal} body={body} onChange={setBody}/>}
        {body.includes('{{') && <p>Replace all template variables before internal review.</p>}
      </div>
      <div className="space-y-5">
        {origin?.deal && <p>Deal · {origin.name} · Choose a linked contact.</p>}
        {row || quote || origin?.lead ? <p>Customer · {row?.customer || quote?.customer || origin?.name}</p> : <Customer source={source} deal={origin?.deal} onChange={id => {setLead(id); setPlan('')}}/>}
        {row || quote ? <p>Source · {amount(row?.terms ?? quote ?? null)}</p> : lead && !origin?.plan && <Plan key={lead} source={source} lead={lead} plan={plan} select={setPlan}/>}
        <PaperSelect value={size} onChange={setSize}/>
        {!!layout.length && <div className="space-y-1"><p>Template roles · in recipient order</p>
          {layout.map((slot,i)=><p key={i} className="capitalize">{i+1}. {slot.role} · {slot.fields.length} fields</p>)}
          <Button variant="outline" size="sm" onClick={()=>setLayout([])}>Reset signing fields</Button></div>}
        <label className="block space-y-2">Recipients · one name per line<Textarea maxLength={1452} value={names} onChange={e => setNames(e.target.value)}/></label>
        <label className="block space-y-2">Renewal notice date<Input type="date" value={renewal} onChange={e => setRenewal(e.target.value)}/></label>
        <p className="text-muted-foreground">{row?'Send contract saves this revision for review. Nothing is sent until you confirm.':'Save the draft to prepare invitations. Saving does not send or charge anything.'}</p>
        <div className="flex flex-wrap gap-2"><Button variant={row?'outline':'default'} disabled={busy || !lead || !title.trim()} onClick={() => save('draft')}>{busy ? 'Saving…' : 'Save draft'}</Button>
          {row && <Button disabled={busy} variant="outline" onClick={() => save('review')}>Internal review</Button>}
          {row && openReview && <Button disabled={busy || !title.trim() || (!!sending && issues.length>0)} onClick={()=>save('review',true)}>
            <Send className="mr-1.5 size-4"/>Send contract
          </Button>}
        </div>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
    </fieldset>
  </section>
}