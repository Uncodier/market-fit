'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Pending } from '@/app/components/skeletons/collection-loading'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { unavailable, type Scope } from '../model'
import { paper, type PaperSize } from '../paper'
import type { Layout } from '../signing/signature-layout'
import { aiConfigured, confirmSources, propose } from './ai'
import { Comparison } from './diff'
import { LibraryView } from './library-view'
import { operations, type Item, type Kind, type Operation, type Reference, type Suggestion } from './schema'

type Props = { source:Scope; body:string; onChange:(body:string)=>void; onPaperChange?:(size:PaperSize)=>void; onLayoutChange?:(layout:Layout)=>void; quoteId?:string; disabled:boolean; hideLibrary?:boolean }
type Preview = {
  size?:PaperSize
  layout?:Layout
  before:string; after:string; label:string; item?:Reference; quoteId?:string; quoteSnapshot?:string; review?:Suggestion
}

export function AuthorPanel(props:Props) {
  if (props.source.demo!==false && props.source.demo!==undefined) return null
  return <Tools key={`${props.source.site}:${props.source.actor}:${props.quoteId || ''}`} {...props}/>
}

function Tools({ source,body,onChange,onPaperChange,onLayoutChange,quoteId,disabled,hideLibrary }:Props) {
  const [tab,setTab] = useState<Kind|'ai'>()
  const [item,setItem] = useState<Item>()
  const [preview,setPreview] = useState<Preview>()
  const [checking,setChecking] = useState(false)
  const [error,setError] = useState('')
  const latest = useRef({body,disabled})
  useLayoutEffect(() => {
    latest.current={body,disabled}
    return () => { latest.current.disabled=true }
  },[body,disabled])
  function select(next?:Kind|'ai', reference?:Item) {
    setPreview(undefined); setError(''); setTab(next); setItem(reference)
  }
  async function apply() {
    if (!preview || checking || disabled || body!==preview.before || preview.after.length>30000) return
    setChecking(true); setError('')
    try {
      const result = await confirmSources(source,{item:preview.item,quoteId:preview.quoteId},preview.quoteSnapshot)
      if (!result.data) return setError(result.error || unavailable)
      if (latest.current.disabled || latest.current.body!==preview.before) return
      if (preview.size) onPaperChange?.(preview.size)
      if (preview.layout) onLayoutChange?.(preview.layout)
      onChange(preview.after); select()
    } catch { setError(unavailable) } finally { setChecking(false) }
  }
  const stale = preview && preview.before!==body
  const tooLong = preview && preview.after.length>30000
  return <fieldset disabled={disabled || checking} className="min-w-0 space-y-3 rounded-lg border p-3 text-sm">
    <legend className="px-1 font-medium">Authoring tools</legend>
    {!preview && <div className="flex flex-wrap gap-2">
      {(['template','clause','ai'] as const).filter(key=>key==='ai' || !hideLibrary).map(key => <Button key={key} type="button" size="sm" aria-pressed={tab===key}
        variant={tab===key ? 'secondary' : 'outline'} onClick={() => select(tab===key ? undefined : key)}>
        {{ template:'Site templates',clause:'Clause library',ai:'AI draft & review' }[key]}</Button>)}
    </div>}
    {preview ? <div className="space-y-3">
      <h3 className="font-medium break-words">Review changes · {preview.label}</h3>
      {preview.size && <p>Page size · {paper[preview.size].label}</p>}
      {preview.layout && <p>Recipient roles · {preview.layout.map(p=>p.role).join(', ') || 'Default signing fields'}</p>}
      <Comparison before={preview.before} after={preview.after} review={preview.review}/>
      {preview.review && <p>AI can make mistakes. Check legal and commercial terms against their sources. Changes are not approved or saved.</p>}
      {stale && <p role="alert">The document changed. Discard and preview again.</p>}
      {tooLong && <p role="alert">This would exceed the document limit of 30,000 characters.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {(preview.before!==preview.after || preview.size) && <Button type="button" size="sm" disabled={stale || tooLong} onClick={apply}>
          {checking ? 'Checking sources…' : 'Apply to document'}</Button>}
        <Button type="button" variant="outline" size="sm" onClick={() => {setPreview(undefined);setError('')}}>Discard proposal</Button>
      </div>
    </div> : tab==='ai' ? <AuthorForm source={source} body={body} quoteId={quoteId} item={item} clear={() => setItem(undefined)} preview={setPreview}/>
      : tab && <LibraryView key={tab} source={source} body={body} kind={tab} onSelectForAI={chosen => select('ai',chosen)}
        preview={(chosen,after) => setPreview({ before:body,after,label:`${chosen.title} v${chosen.revision}`,item:{id:chosen.id,revision:chosen.revision},
          layout:chosen.kind==='template' ? chosen.signing_layout ?? [] : undefined,
          size:chosen.kind==='template' ? chosen.paper_size ?? 'A4' : undefined })}/>}
  </fieldset>
}

type FormProps = Pick<Props,'source'|'body'|'quoteId'> & { item?:Item; clear:()=>void; preview:(proposal:Preview)=>void }
function AuthorForm({ source,body,quoteId,item,clear,preview }:FormProps) {
  const [operation,setOperation] = useState<Operation>(body.trim() ? 'rewrite' : 'draft')
  const [agreement,setAgreement] = useState('')
  const [language,setLanguage] = useState('English')
  const [jurisdiction,setJurisdiction] = useState('')
  const [instruction,setInstruction] = useState('')
  const [includeQuote,setIncludeQuote] = useState(false)
  const [configured,setConfigured] = useState<boolean>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const mounted = useRef(false)
  const document = operation==='draft' ? '' : body
  const selection = {operation,agreement,language,jurisdiction,instruction:instruction.trim(),body:document,
    quoteId:includeQuote ? quoteId : undefined,item:item && {id:item.id,revision:item.revision}}
  const consentScope = JSON.stringify(selection)
  const [consent,setConsent] = useState('')
  const hasSource = operation==='draft' || !!body.trim() || (operation==='rewrite' && !!item)
  const ready = agreement.trim() && language.trim() && jurisdiction.trim() && hasSource && consent===consentScope
  const {actor,site} = source
  useEffect(() => {
    let active=true
    mounted.current=true
    void aiConfigured({actor,site}).then(result => {
      if (active) {setConfigured(result.data);setError(result.error || '')}
    }).catch(() => { if (active) setError(unavailable) })
    return () => { active=false; mounted.current=false }
  },[actor,site])
  async function generate() {
    if (!ready || busy || !configured) return
    setBusy(true); setError(''); setConsent('')
    try {
      const result = await propose(source,{...selection,consent:true})
      if (!mounted.current) return
      if (!result.data) return setError(result.error || unavailable)
      preview({before:body,after:result.data.body || body,review:result.data,item:selection.item,
        layout:result.data.body && item?.kind==='template' ? item.signing_layout ?? [] : undefined,
        size:result.data.body && item?.kind==='template' ? item.paper_size ?? 'A4' : undefined,
        label:`AI ${operations[operation]}${item ? ` · ${item.title} v${item.revision}` : ''}`,
        quoteId:selection.quoteId,quoteSnapshot:result.data.quoteSnapshot})
    } catch { setError(unavailable) } finally { setBusy(false) }
  }
  if (configured === undefined && !error) return <Pending label="Checking AI availability">
    <div className="grid gap-3 sm:grid-cols-2">{[0,1,2,3].map(i => <div key={i} className="space-y-2">
      <Skeleton className="h-3 w-24"/><Skeleton className="h-10 w-full"/>
    </div>)}</div>
  </Pending>
  if (!configured) return <p role="status">{error || 'Contract AI is off. Ask an administrator to configure the text API and enable contract AI.'}</p>
  return <fieldset disabled={busy} className="min-w-0 space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <label>Action<select className="block w-full rounded border bg-background p-2" value={operation} onChange={e => setOperation(e.target.value as Operation)}>
        {Object.entries(operations).map(([value,label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
      <label>Agreement type<Input maxLength={100} placeholder="Services agreement" value={agreement} onChange={e => setAgreement(e.target.value)}/></label>
      <label>Language<Input maxLength={60} value={language} onChange={e => setLanguage(e.target.value)}/></label>
      <label>Jurisdiction<Input maxLength={120} placeholder="Country or state" value={jurisdiction} onChange={e => setJurisdiction(e.target.value)}/></label>
    </div>
    <label className="block">Drafting brief (optional)<Textarea maxLength={1500} value={instruction} onChange={e => setInstruction(e.target.value)}
      placeholder="Describe the scope, duration or changes to propose."/></label>
    {item && <p className="break-words">Approved {item.kind}: {item.title} v{item.revision} <Button type="button" variant="ghost" size="sm" onClick={clear}>Remove reference</Button></p>}
    {quoteId && <label className="block"><input type="checkbox" checked={includeQuote} onChange={e => setIncludeQuote(e.target.checked)}/> Include linked quote line names and recurrence (not prices)</label>}
    {!hasSource && <p>Add document text first.</p>}
    <p>Remove private details, links, codes and signatures. AI suggestions require human review. Usage may incur costs.</p>
    <label className="block"><input type="checkbox" checked={consent===consentScope} onChange={e => setConsent(e.target.checked ? consentScope : '')}/> I authorize sending this brief and settings{operation!=='draft' ? ', the entire document' : ' (not the current document)'}{item && ', the selected library text'}{includeQuote && ', selected quote details'} to the configured AI provider for this request.</label>
    <Button type="button" size="sm" disabled={!ready} onClick={generate}>{busy ? 'Preparing suggestion…' : 'Preview AI proposal'}</Button>
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </fieldset>
}