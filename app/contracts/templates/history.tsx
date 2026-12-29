'use client'

import { useEffect, useRef, useState } from 'react'
import { documentListShellClassName, StatusDot } from '@/app/components/documents/document-list'
import { Button } from '@/app/components/ui/button'
import { Clock } from '@/app/components/ui/icons'
import { Comparison } from '../author/diff'
import { compose } from '../author/composition'
import { libraryHistory, libraryVersion } from '../author/library'
import type { HistoryPage, Item, Snapshot, VersionSummary } from '../author/schema'
import { unavailable, type Source } from '../model'
import { Failure, Read } from '../workspace'
import { sampleHistory } from './demo'
import { Positions, RecipientRoles } from './positions'

type Props={item:Item;source:Source}
type Selection={revision:number;mode:'view'|'compare'}

function VersionDetails({item,snapshot,mode}:{item:Item;snapshot:Snapshot;mode:Selection['mode']}) {
  const compare=mode==='compare'
  const layout=snapshot.signing_layout ?? []
  const layoutChanged=JSON.stringify(layout)!==JSON.stringify(item.signing_layout ?? [])
  const before=compose(snapshot),after=compose(item)
  const clausesChanged=JSON.stringify(snapshot.clauses ?? [])!==JSON.stringify(item.clauses ?? [])
  return <div className="space-y-3 [overflow-wrap:anywhere]">
    {compare ? <>
      <h3 className="font-semibold">Version {snapshot.revision} → Version {item.revision}</h3>
      {snapshot.title!==item.title && <p>Title: {snapshot.title} → {item.title}</p>}
      {snapshot.status!==item.status && <p className="capitalize">Status: {snapshot.status} → {item.status}</p>}
      {item.kind==='template' && snapshot.paper_size!==item.paper_size && <p>Page size: {snapshot.paper_size} → {item.paper_size}</p>}
      {before===after ? <p className="text-muted-foreground">Document text unchanged.</p> :
        <Comparison before={before} after={after} label="Version changes"/>}
    </> : <div role="region" aria-label={`Version ${snapshot.revision} text`} tabIndex={0}
      className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border bg-background p-4 leading-relaxed">{before}</div>}
    {item.kind==='template' && (compare?clausesChanged:!!snapshot.clauses?.length) && <div className="space-y-2">
      {(compare?[snapshot,item]:[snapshot]).map(v=><p key={v.revision}>Clauses · v{v.revision}: {v.clauses?.map(link=>
        `${link.title} v${link.revision} (${link.required?'required':'optional'}${link.custom!==null?', customized':''})`).join(' · ') || 'None'}</p>)}
    </div>}
    {item.kind==='template' && (!compare || layoutChanged) && <details>
      <summary className="cursor-pointer font-medium">{compare?'Recipient roles or fields changed':'Recipient roles and fields'}</summary>
      <div className="mt-3 space-y-4">
        {compare && <h4 className="font-semibold">Version {snapshot.revision}</h4>}
        <RecipientRoles layout={layout}/><Positions layout={layout}/>
        {compare && <><h4 className="font-semibold">Current version</h4>
          <RecipientRoles layout={item.signing_layout ?? []}/><Positions layout={item.signing_layout ?? []}/></>}
      </div>
    </details>}
  </div>
}

function VersionRow({row,item,source,selection,select}:Props & {
  row:VersionSummary;selection?:Selection;select:(next?:Selection)=>void
}) {
  const current=row.revision===item.revision
  const mode=selection?.revision===row.revision ? selection.mode : undefined
  const panel=`revision-${row.revision}`
  const action=(value:Selection['mode'],label:string)=><Button size="sm" variant={mode===value?'secondary':'ghost'}
    aria-label={`${label} version ${row.revision}`} aria-expanded={mode===value} aria-controls={mode===value?panel:undefined}
    onClick={()=>select(mode===value?undefined:{revision:row.revision,mode:value})}>
    {mode===value?'Close':label}
  </Button>
  return <li className={mode?'bg-muted/30':undefined}>
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-60 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Version {row.revision}</span>
          {current && <span aria-current="true" className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium">Current</span>}
          <StatusDot status={row.status==='approved'?'completed':'draft'} label={row.status==='approved'?'Approved':'Draft'}/>
        </div>
        <p className="break-words">{row.title}</p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {row.updated_at && <><Clock aria-hidden className="size-3.5"/><time dateTime={row.updated_at}>
            {new Date(row.updated_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}
          </time></>}
          {item.kind==='template' && <span>· {row.paper_size ?? 'A4'}</span>}
        </div>
      </div>
      <div className="flex items-center gap-1">
        {action('view','View')}
        {!current && action('compare','Compare')}
      </div>
    </div>
    {mode && <div id={panel} className="border-t border-border/50 p-4">
      {current ? <VersionDetails item={item} snapshot={item} mode={mode}/> :
        <Read<Snapshot> load={async()=>{
          if (!source.demo) return libraryVersion(source,{id:item.id,revision:row.revision})
          const data=sampleHistory(item).find(v=>v.revision===row.revision)
          return data ? {data} : {error:unavailable}
        }}>{snapshot=><VersionDetails item={item} snapshot={snapshot} mode={mode}/>}</Read>}
    </div>}
  </li>
}

function VersionList({item,source,initial}:Props & {initial:HistoryPage}) {
  const [{rows,more},setHistory]=useState(initial)
  const [selection,select]=useState<Selection>()
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(false)
  const next=useRef<HTMLButtonElement>(null)
  const cursor=rows[rows.length-1]?.revision
  useEffect(()=>{
    if (!more || loading || error || !next.current || typeof IntersectionObserver==='undefined') return
    const observer=new IntersectionObserver(entries=>{
      if (entries.some(entry=>entry.isIntersecting)) setLoading(true)
    },{rootMargin:'200px'})
    observer.observe(next.current)
    return ()=>observer.disconnect()
  },[more,loading,error])
  useEffect(()=>{
    if (!loading || source.demo || !cursor) return
    let active=true
    libraryHistory(source,{id:item.id,revision:cursor}).then(result=>{
      if (!active) return
      const page=result.data
      if (!page) setError(result.error || unavailable)
      else setHistory(prev=>({rows:[...prev.rows,...page.rows],more:page.more}))
    }).catch(()=>{if (active) setError(unavailable)}).finally(()=>{if (active) setLoading(false)})
    return ()=>{active=false}
  },[loading,source,item.id,cursor])
  return <section className="space-y-3 text-sm">
    <h2 className="text-base font-semibold">Version history</h2>
    <ol aria-label="Saved versions" className={documentListShellClassName('divide-y divide-border/60')}>
      {[item,...rows].map(row=><VersionRow key={row.revision} row={row} item={item} source={source} selection={selection} select={select}/>)}
    </ol>
    {!rows.length && <p className="text-muted-foreground">No earlier versions available.</p>}
    {error ? <Failure message={error} retry={()=>{setError('');setLoading(true)}}/> : more &&
      <Button ref={next} size="sm" variant="outline" disabled={loading} onClick={()=>setLoading(true)}
        aria-busy={loading} aria-label={loading ? 'Loading versions' : undefined}>
        {loading ? <span className="h-4 w-32 animate-pulse rounded-md bg-muted motion-reduce:animate-none"/> : 'Load older versions'}
      </Button>}
  </section>
}

export function History({item,source}:Props) {
  if (source.demo || item.revision===1) return <VersionList item={item} source={source}
    initial={{rows:source.demo?sampleHistory(item).slice(1):[],more:false}}/>
  return <Read<HistoryPage> load={()=>libraryHistory(source,{id:item.id,revision:item.revision})}>
    {initial=><VersionList item={item} source={source} initial={initial}/>}
  </Read>
}