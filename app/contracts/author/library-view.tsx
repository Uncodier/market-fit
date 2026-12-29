import { useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Pending } from '@/app/components/skeletons/collection-loading'
import { CollectionTable } from '@/app/components/skeletons/collection-tables'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/app/components/ui/table'
import { DocumentListHead, DocumentListRow, StatusDot, documentListShellClassName } from '@/app/components/documents/document-list'
import { unavailable, type Scope } from '../model'
import { PaperSelect } from '../paper-select'
import { paper, type PaperSize } from '../paper'
import { changeLibrary, listLibrary, readLibrary } from './library'
import { compose } from './composition'
import { ClauseOptions } from './options'
import type { Change, Item, Kind, Listing, Reference } from './schema'

type Props = { source:Scope; body:string } & (
  { kind:Kind; preview:(item:Item,after:string)=>void; onSelectForAI:(item:Item)=>void; onLink?:never } |
  { kind:'clause'; onLink:(item:Item)=>void; preview?:never; onSelectForAI?:never }
)

export function LibraryView({ source,body,kind,preview,onSelectForAI,onLink }:Props) {
  const [excluded,setExcluded]=useState<string[]>([])
  const [search,setSearch] = useState('')
  const [page,setPage] = useState(0)
  const [listing,setListing] = useState<Listing>()
  const [selected,setSelected] = useState<Item>()
  const [title,setTitle] = useState('')
  const [text,setText] = useState('')
  const [size,setSize] = useState<PaperSize>('A4')
  const [confirmed,setConfirmed] = useState(false)
  const [editing,setEditing] = useState(false)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [error,setError] = useState('')
  const [confirm,setConfirm] = useState<'approve'|'archive'|'withdraw'>()
  const ref = selected && {id:selected.id,revision:selected.revision}
  const max = kind==='clause' ? 8000 : 30000
  const composed=selected ? compose(selected,excluded) : ''

  function reset() {
    setExcluded([])
    setSelected(undefined); setEditing(false); setError(''); setMessage(''); setConfirm(undefined); setConfirmed(false)
  }
  function edit(item?:Item) {
    setSize(item?.paper_size ?? 'A4')
    reset(); setSelected(item); setEditing(true); setTitle(item?.title || ''); setText(item?.body || '')
  }
  async function browse(next:number) {
    reset(); setBusy(true); setListing(undefined)
    try {
      const result = await listLibrary(source,{ kind,page:next,search })
      if (!result.data) return setError(result.error || unavailable)
      setListing(result.data); setPage(next)
    } catch { setError(unavailable) } finally { setBusy(false) }
  }
  async function open(item:Reference) {
    reset(); setBusy(true)
    try {
      const result = await readLibrary(source,{id:item.id,revision:item.revision},false)
      if (!result.data) return setError(result.error || unavailable)
      setSelected(result.data)
    } catch { setError(unavailable) } finally { setBusy(false) }
  }
  async function update(input:Change) {
    setBusy(true); setError(''); setMessage('')
    try {
      const result = await changeLibrary(source,input)
      if (!result.data) return setError(result.error || unavailable)
      reset(); setListing(undefined); setSearch('')
      if (input.action!=='archive') await open(result.data)
      setMessage(input.action==='archive' ? 'Archived.' : `Library revision ${result.data.revision} saved.`)
    } catch { setError('Update not confirmed. Check the library before retrying.') } finally { setBusy(false) }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-3">
    <legend className="pb-1 font-medium">Private site {kind} library</legend>
    <p className="text-muted-foreground">Only authorized commercial administrators can access this library. Approval is for reuse, not legal advice.</p>
    {!selected && !editing && <>
      <div className="flex flex-wrap items-center gap-2">
        <Input className="min-w-32 flex-1" aria-label={`Search ${kind}s`} placeholder="Filter by title" maxLength={120} value={search}
          onChange={e => {setSearch(e.target.value); setListing(undefined)}}/>
        <Button type="button" variant="outline" size="sm" onClick={() => browse(0)}>Browse {kind}s</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => edit()}>New {kind}</Button>
      </div>
      {listing && <>
        {!listing.rows.length && <p>No {kind}s found.</p>}
        {!!listing.rows.length && <div className={documentListShellClassName()}>
          <Table aria-label={kind==='template'?'Templates':'Clauses'}>
            <TableHeader><TableRow><DocumentListHead>{kind}</DocumentListHead><DocumentListHead className="w-28">Status</DocumentListHead></TableRow></TableHeader>
            <TableBody>{listing.rows.map(row=><DocumentListRow key={row.id} className="cursor-default">
              <TableCell className="px-4 [overflow-wrap:anywhere]">
                <button type="button" className="text-left font-medium hover:underline" aria-label={`Open ${row.title}`} onClick={()=>open(row)}>{row.title}</button>
                <p className="text-xs text-muted-foreground">v{row.revision}{kind==='template' && ` · ${paper[row.paper_size ?? 'A4'].label}`}</p>
              </TableCell>
              <TableCell><StatusDot label={row.status} status={row.status==='approved'?'completed':'draft'}/></TableCell>
            </DocumentListRow>)}</TableBody>
          </Table>
        </div>}
        {(page>0 || listing.more) && <div className="flex gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={!page} onClick={() => browse(page-1)}>Previous</Button>
          <Button type="button" size="sm" variant="ghost" disabled={!listing.more} onClick={() => browse(page+1)}>Next</Button>
        </div>}
      </>}
    </>}
    {editing && <>
      {kind==='template' && <PaperSelect value={size} onChange={next=>{setSize(next);setConfirmed(false)}}/>}
      <label className="block">Reusable title<Input value={title} maxLength={120} onChange={e => {setTitle(e.target.value);setConfirmed(false)}}/></label>
      <label className="block">Reusable text<Textarea className="min-h-40" value={text} maxLength={max}
        placeholder="Use variables such as {{lead.name}} and {{contract.start_date}}." onChange={e => {setText(e.target.value);setConfirmed(false)}}/></label>
      <p>Use placeholders for names, dates, recipient roles and commercial terms. Never include customer information, links or signatures.</p>
      <label className="block"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/> I verified this is reusable text without customer data.</label>
      <Button type="button" size="sm" disabled={!confirmed || !title.trim() || !text.trim()}
        onClick={() => update({action:'save',item:ref,kind,title,body:text,anonymous:true,...(kind==='template'?{paper_size:size}:{})})}>Save {kind} draft</Button>
    </>}
    {selected && !editing && <>
      {kind==='template' && <p>{paper[selected.paper_size ?? 'A4'].label}</p>}
      <h4 className="font-medium break-words">{selected.title} · {selected.status} · v{selected.revision}</h4>
      {selected.status==='approved' && !confirm && <ClauseOptions item={selected} excluded={excluded} onChange={setExcluded}/>}
      <div className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded border p-3" tabIndex={0}>{composed}</div>
      <div className="flex flex-wrap gap-2">
        {confirm && ref ? <>
          <p className="w-full">{confirm==='archive' ? 'Archiving permanently removes this item from the library.' : confirm==='approve'
            ? 'Approve this exact revision for site reuse? Check for customer information first.' : 'Withdraw approval and return this item to draft?'}</p>
          <Button type="button" size="sm" onClick={() => update({action:confirm,item:ref})}>Confirm {confirm}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setConfirm(undefined)}>Cancel</Button>
        </> : <>
          {selected.status==='approved' ? <>
            {onLink ? <Button type="button" size="sm" onClick={()=>onLink(selected)}>Link clause</Button> : <>
              <Button type="button" size="sm" onClick={() => preview(selected,body ? `${body}\n\n${composed}` : composed)}>Insert {kind}</Button>
              {body && kind==='template' && <Button type="button" size="sm" variant="outline" onClick={() => preview(selected,composed)}>Replace with template</Button>}
              {!excluded.length && <Button type="button" variant="outline" size="sm" onClick={() => onSelectForAI(selected)}>Use with AI</Button>}
            </>}
            {!onLink && <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm('withdraw')}>Withdraw approval</Button>}
          </> : <>
            <Button type="button" size="sm" variant="outline" onClick={() => edit(selected)}>Edit {kind}</Button>
            <Button type="button" size="sm" onClick={() => setConfirm('approve')}>Approve for reuse</Button>
          </>}
          {!onLink && <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm('archive')}>Archive</Button>}
        </>}
      </div>
    </>}
    {(selected || editing) && <Button type="button" variant="ghost" size="sm" onClick={reset}>Back to library</Button>}
    {busy && <Pending label="Updating contract library">
      {!listing && !selected && !editing ? <CollectionTable rows={3} columnClasses={['', 'w-28']}
        cells={[<div key="item" className="space-y-2"><Skeleton className="h-4 w-3/4"/><Skeleton className="h-3 w-1/2"/></div>, 'h-4 w-16']}/>
        : <Skeleton className="h-4 w-36 max-w-full"/>}
    </Pending>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </fieldset>
}