'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { useDetailViewLeaveGuard } from '@/app/hooks/use-detail-view-leave-guard'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { Tabs, TabsContent } from '@/app/components/ui/tabs'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import { Copy, Pencil } from '@/app/components/ui/icons'
import { EntityAvatar } from '@/app/components/documents/document-list'
import { ProgressiveStatusBar } from '@/app/components/ui/progressive-status-bar'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { changeLibrary } from '../author/library'
import { AuthorPanel } from '../author/panel'
import { variables, type Item, type Kind, type Change } from '../author/schema'
import { PaperPreview } from '../document'
import { PaperSelect } from '../paper-select'
import { paper, type PaperSize } from '../paper'
import { layoutSchema, type Layout } from '../signing/signature-layout'
import type { Source } from '../model'
import { History } from './history'
import { Clauses, LinkedTemplates } from './clauses'
import { compose } from '../author/composition'
import { Positions, RecipientRoles } from './positions'
import { variableGroups } from './variables'

type Props={source:Source;item?:Item;kind:Kind;startEditing?:boolean}
const prompts={approve:'Approve this exact revision for reuse?',withdraw:'Withdraw approval and return this item to draft?',archive:'Archive this item? It will no longer be available for reuse.'}

export function TemplateDetail({source,item,kind,startEditing}:Props) {
  const router=useRouter()
  const template=kind==='template'
  const copyTitle=`Copy of ${item?.title ?? kind}`.slice(0,120)
  const [edit,setEdit]=useState(!source.demo && (!item || (!!startEditing && item.status==='draft')))
  const [copy,setCopy]=useState(false)
  const [tab,setTab]=useState(edit?'edit':'preview')
  const [title,setTitle]=useState(item?.title ?? '')
  const [body,setBody]=useState(item?.body ?? '')
  const [clauses,setClauses]=useState(item?.clauses ?? [])
  const documentBody=compose({body,clauses})
  const [size,setSize]=useState<PaperSize>(item?.paper_size ?? 'A4')
  const [layout,setLayout]=useState<Layout>(item?.signing_layout ?? [])
  const [confirmed,setConfirmed]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const input=useRef<HTMLTextAreaElement>(null)
  const mounted=useRef(false)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  const version=JSON.stringify([title,body,size,layout,clauses])
  const dirty=edit && version!==JSON.stringify([copy?copyTitle:item?.title ?? '',item?.body ?? '',item?.paper_size ?? 'A4',item?.signing_layout ?? [],item?.clauses ?? []])
  useDetailViewLeaveGuard({busy,dirty})
  const list=`/contracts/templates?kind=${kind}`
  const reference=!copy && item ? {id:item.id,revision:item.revision} : undefined
  const approved=!edit && item?.status==='approved'
  const validLayout=layoutSchema.safeParse(layout).success
  const tabs=[
    ...(edit?[{value:'edit',label:'Editor'}]:[]),
    {value:'preview',label:'Preview'},
    ...(template?[{value:'clauses',label:'Clauses'},{value:'recipients',label:'Recipients'},{value:'fields',label:'Fields'}]
      :reference && !edit?[{value:'templates',label:'Templates'}]:[]),
    ...(item && !edit?[{value:'history',label:'History'}]:[]),
  ]
  const max=template?30000:8000
  const invalidClause=clauses.some(c=>c.custom!==null && !c.custom.trim())
  const ready=title.trim() && body.trim() && documentBody.length<=max && !invalidClause && version===confirmed && validLayout
  async function update(action:Change['action'],openEditor=false) {
    if (busy || source.demo) return
    let change:Change
    if (action==='save') {
      if (!ready) return
      change={action,kind,title,body,item:reference,anonymous:true,...(template?{paper_size:size,signing_layout:layout,clauses}:{})}
    } else {
      if (!reference || !window.confirm(openEditor?'Editing withdraws approval immediately. This item will be unavailable for reuse until approved again. Continue?':prompts[action])) return
      change={action,item:reference}
    }
    setBusy(true);setError('')
    try {
      const result=await changeLibrary(source,change)
      if (!mounted.current) return
      if (!result.data) {setBusy(false);setError(result.error || 'Update unavailable.');return}
      router.replace(action==='archive'?list:`/contracts/templates/${result.data.id}?revision=${result.data.revision}${openEditor?'&edit=1':''}`)
    } catch {setBusy(false);setError('Update not confirmed. Check the library before retrying.')}
  }
  function insert(token:string) {
    const el=input.current
    if (!el) return
    const start=el.selectionStart
    const next=body.slice(0,start)+token+body.slice(el.selectionEnd)
    if (next.length>max) return setError('Document length limit reached.')
    setBody(next)
    requestAnimationFrame(()=>{el.focus();el.setSelectionRange(start+token.length,start+token.length)})
  }
  function begin(duplicate:boolean) {
    if (!item || busy) return
    if (!duplicate && !source.demo && item.status==='approved') return void update('withdraw',true)
    setTitle(duplicate?copyTitle:item.title)
    setCopy(duplicate);setEdit(true);setTab('edit');setError('');setConfirmed('')
  }
  function cancel() {
    if (dirty && !window.confirm('Discard your unsaved changes?')) return
    if (!item) return router.replace(list)
    setTitle(item.title);setBody(item.body);setSize(item.paper_size ?? 'A4');setLayout(item.signing_layout ?? [])
    setClauses(item.clauses ?? []);setConfirmed('');setError('');setTab('preview');setEdit(false);setCopy(false)
  }
  return <Tabs value={tab} onValueChange={setTab} className="min-w-0">
    <StickyHeader><div className="flex w-full min-w-0 items-center justify-between gap-4">
      <ResponsiveTabsList tabs={tabs} activeTab={tab} onTabChange={setTab} aria-label="Library item"
        containerClassName="flex-1" className="w-auto max-w-full flex-1"/>
      <div role="group" aria-label="Approval status" className="flex max-w-[48%] shrink-0 items-center overflow-x-auto">
        <ProgressiveStatusBar current={approved?'approved':'draft'} forwardPath={['draft','approved'] as const}
          labels={{draft:'Draft',approved:'Approved'}} styles={{draft:'bg-muted',approved:'bg-emerald-500'}}
          disabled={busy || edit || source.demo || !item} onChange={status=>update(status==='approved'?'approve':'withdraw')}/>
      </div>
    </div></StickyHeader>
    <div className="space-y-5 px-4 py-5 lg:px-8">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <EntityAvatar name={title || kind} className="h-11 w-11 text-sm"/>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <h1 className="text-xl font-semibold leading-tight">{copy ? title || `New ${kind}` : item?.title || `New ${kind}`}</h1>
            {item && <p className="mt-1 text-xs text-muted-foreground">{copy ? `Unsaved copy of ${item.title}` : `Revision ${item.revision} · ${item.updated_at?.slice(0,10)}`}</p>}
          </div>
        </div>
        <div role="group" aria-label="Library actions" className="flex flex-wrap items-center gap-1 lg:max-w-[50%] lg:justify-end">
          {edit ? <Button size="sm" variant="ghost" onClick={cancel} disabled={busy}>Cancel</Button> : item && <>
            <Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={()=>begin(true)}>
              <Copy className="mr-1.5 size-3.5"/>Duplicate
            </Button>
            <Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={()=>begin(false)}>
              <Pencil className="mr-1.5 size-3.5"/>Edit
            </Button>
            {!source.demo && <>
              <Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={()=>update('archive')}>Archive</Button>
              {template && approved && !busy && <Button size="sm" className="h-8" asChild>
                <NavigationLink href={`/contracts/new?template=${item.id}&revision=${item.revision}`}>Use template</NavigationLink>
              </Button>}
            </>}
          </>}
        </div>
      </header>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {source.demo && edit && <p role="status" className="text-sm text-muted-foreground">Demo preview only. Changes will not be saved.</p>}
      <fieldset disabled={busy} className="grid min-w-0 gap-6 border-t pt-5 text-sm lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          {edit && <TabsContent value="edit" forceMount className="mt-0 space-y-4 data-[state=inactive]:hidden">
            <label className="block space-y-2">Title<Input maxLength={120} value={title} onChange={e=>setTitle(e.target.value)}/></label>
            <label className="block">Insert variable<select className="mt-2 block w-full rounded border bg-background p-2" value="" onChange={e=>insert(e.target.value)}>
              <option value="" disabled>Choose a field</option>
              {Object.entries(variableGroups).map(([group,tokens])=><optgroup key={group} label={group}>
                {tokens.map(token=><option key={token}>{`{{${token}}}`}</option>)}</optgroup>)}
            </select></label>
            <label className="block space-y-2">Reusable text<Textarea ref={input} maxLength={max} className="min-h-80 p-5 leading-relaxed" value={body} onChange={e=>setBody(e.target.value)}/></label>
            <p className="text-xs text-muted-foreground">{documentBody.length} / {max} characters · Use variables instead of customer details.</p>
            {template && <Button variant="outline" size="sm" onClick={()=>setTab('clauses')}>Manage clauses ({clauses.length})</Button>}
            {!source.demo && <AuthorPanel source={source} body={body} onChange={setBody} disabled={busy} hideLibrary/>}
          </TabsContent>}
          <TabsContent value="preview" className="mt-0 space-y-5">
            {template ? <PaperPreview row={{title:title || 'Untitled template',body:documentBody,paper_size:size,revision:reference?.revision ?? 1}}/>
              : <p className="whitespace-pre-wrap break-words leading-relaxed">{body || 'Empty clause'}</p>}
          </TabsContent>
          {!template && reference && !edit && <TabsContent value="templates" className="mt-0"><LinkedTemplates source={source} id={reference.id}/></TabsContent>}
          {template && <>
            <TabsContent value="clauses" className="mt-0"><Clauses source={source} links={clauses} onChange={edit?setClauses:undefined}/></TabsContent>
            <TabsContent value="recipients" className="mt-0"><RecipientRoles layout={layout} onChange={edit?setLayout:undefined}/></TabsContent>
            <TabsContent value="fields" className="mt-0"><Positions layout={layout} onChange={edit?setLayout:undefined}/></TabsContent>
          </>}
          {!validLayout && <p role="alert" className="mt-3 text-destructive">Include at least one signer and a signature for each signer. Check page bounds, minimum size (13% × 4%) and overlapping fields.</p>}
          {item && !edit && <TabsContent value="history" className="mt-0"><History key={`${item.id}:${item.revision}`} item={item} source={source}/></TabsContent>}
        </div>
        <aside className="min-w-0 space-y-4 border-t pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          {template && (edit?<PaperSelect value={size} onChange={setSize}/>:<p>{paper[size].label}</p>)}
          {!!variables(documentBody).length && <div><h2 className="mb-2 font-medium">Variables</h2><ul className="max-h-48 overflow-auto break-all font-mono text-xs leading-6">{variables(documentBody).map(v=><li key={v}>{v}</li>)}</ul></div>}
          {invalidClause && <p role="alert">Fill in the customized clause or reset it to the linked text.</p>}
          {documentBody.length>max && <p role="alert">Shorten the document and clauses to {max} characters.</p>}
          {!source.demo && edit && <>
            <label className="block"><input type="checkbox" checked={version===confirmed} onChange={e=>setConfirmed(e.target.checked?version:'')}/> I verified this is reusable text without customer data.</label>
            <Button disabled={!ready} onClick={()=>update('save')}>Save {kind} draft</Button>
          </>}
        </aside>
      </fieldset>
    </div>
  </Tabs>
}