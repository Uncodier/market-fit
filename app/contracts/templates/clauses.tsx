'use client'

import { useId, useState } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Button } from '@/app/components/ui/button'
import { ArrowDown, ArrowUp, GripHorizontal, Plus } from '@/app/components/ui/icons'
import { Textarea } from '@/app/components/ui/textarea'
import { StatusDot, documentListShellClassName } from '@/app/components/documents/document-list'
import { Comparison } from '../author/diff'
import { pin } from '../author/composition'
import { clauseHeads, readLibrary, usingTemplates } from '../author/library'
import { LibraryView } from '../author/library-view'
import type { ClauseLink, Item, Listing } from '../author/schema'
import type { Source } from '../model'
import { Read } from '../workspace'
import { samples } from './demo'

type Head=Listing['rows'][number]
const path=(row:Head)=>`/contracts/templates/${row.id}?revision=${row.revision}`

export function LinkedTemplates({source,id}:{source:Source;id:string}) {
  const [page,setPage]=useState(0)
  return <section className="space-y-4">
    <h2 className="text-base font-semibold">Templates using this clause</h2>
    <Read<Listing> key={`${id}:${page}`} load={async()=>source.demo ? {data:{
      rows:samples(source.site).filter(t=>t.clauses?.some(c=>c.id===id)),more:false,
    }} : usingTemplates(source,id,page)}>{({rows,more})=><>
      {rows.length ? <ul className={documentListShellClassName('divide-y')}>
        {rows.map(t=><li key={t.id}><NavigationLink href={path(t)} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-muted/40">
          <span className="min-w-0 break-words font-medium">{t.title} · v{t.revision}</span>
          <StatusDot label={t.status==='approved'?'Approved':'Draft'} status={t.status==='approved'?'completed':'draft'}/>
        </NavigationLink></li>)}
      </ul> : <p className="text-muted-foreground">No linked templates found.</p>}
      {(page>0 || more) && <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={!page} onClick={()=>setPage(page-1)}>Previous</Button>
        <Button variant="outline" size="sm" disabled={!more} onClick={()=>setPage(page+1)}>Next</Button>
      </div>}
    </>}</Read>
  </section>
}

type Props={source:Source;links:ClauseLink[];onChange?:(links:ClauseLink[])=>void}

function ClauseRow({source,links,onChange,index,head}:{index:number;head?:Head} & Props) {
  const link=links[index]
  const [compare,setCompare]=useState(false)
  const {setNodeRef,setActivatorNodeRef,attributes,listeners,transform,transition,isDragging}=useSortable({id:link.id,disabled:!onChange})
  const update=(next:ClauseLink)=>onChange?.(links.map(c=>c.id===link.id?next:c))
  const newer=head?.status==='approved' && head.revision>link.revision
  const status=!head?'Source unavailable':head.status==='draft'?'Source in draft':newer?'Update available':'Up to date'
  const effective=link.custom ?? link.body
  return <li ref={setNodeRef} style={{transform:CSS.Translate.toString(transform),transition}}
    className={`space-y-3 bg-card p-4 [overflow-wrap:anywhere] ${isDragging?'relative z-10 shadow-md':''}`}>
    <div className="flex flex-wrap items-start gap-3">
      {onChange && <button ref={setActivatorNodeRef} {...attributes} {...listeners} className="touch-none cursor-grab p-1"
        aria-label={`Reorder ${link.title}`}><GripHorizontal className="size-4"/></button>}
      <div className="min-w-0 flex-1 basis-40">
        <h3 className="font-medium">{index+1}. {head && !onChange ? <NavigationLink href={path(head)} className="hover:underline">{link.title}</NavigationLink> : link.title}</h3>
        <p className="mt-1 text-xs text-muted-foreground">v{link.revision} · {link.required?'Required':'Optional'}{link.custom!==null && ' · Customized'}</p>
      </div>
      <StatusDot label={status} status={newer || head?.status!=='approved'?'pending':'completed'}/>
    </div>
    {onChange && link.custom!==null ? <label className="block">Template-only text
      <Textarea value={link.custom} className="mt-2" maxLength={8000} onChange={e=>update({...link,custom:e.target.value})}/>
    </label> : <p className="max-h-48 overflow-auto whitespace-pre-wrap leading-relaxed">{effective}</p>}
    {(onChange || newer) && <div className="flex flex-wrap items-center gap-2">
      {onChange && <>
        <Button size="sm" variant="ghost" aria-label={`Move ${link.title} up`} disabled={!index} onClick={()=>onChange(arrayMove(links,index,index-1))}><ArrowUp className="size-4"/></Button>
        <Button size="sm" variant="ghost" aria-label={`Move ${link.title} down`} disabled={index===links.length-1} onClick={()=>onChange(arrayMove(links,index,index+1))}><ArrowDown className="size-4"/></Button>
        <label className="mr-2 flex items-center gap-2"><input type="checkbox" checked={link.required} aria-label={`Require ${link.title}`}
          onChange={e=>update({...link,required:e.target.checked})}/>Required</label>
        <Button size="sm" variant="outline" onClick={()=>update({...link,custom:link.custom===null?link.body:null})}>{link.custom===null?'Customize':'Reset to linked text'}</Button>
        <Button size="sm" variant="ghost" onClick={()=>{
          if (window.confirm('Unlink this clause and remove its text from the template?')) onChange(links.filter(c=>c.id!==link.id))
        }}>Unlink</Button>
      </>}
      {newer && <Button size="sm" variant="outline" aria-expanded={compare} onClick={()=>setCompare(!compare)}>{compare?'Close comparison':`Compare v${head.revision}`}</Button>}
    </div>}
    {compare && newer && <Read<Item> key={head.revision} load={async()=>{
      if (!source.demo) return readLibrary(source,{id:link.id,revision:head.revision},true)
      const data=samples(source.site).find(c=>c.id===link.id && c.revision===head.revision)
      return data ? {data} : {error:'Sample clause unavailable.'}
    }}>{latest=><div className="space-y-3 rounded-md border p-3">
      <h4 className="font-medium">{latest.title} · v{link.revision} → v{latest.revision}</h4>
      {effective===latest.body ? <p>Text unchanged.</p> : <Comparison before={effective} after={latest.body} label="Clause changes"/>}
      {onChange ? <Button size="sm" onClick={()=>{
        if (link.custom!==null && !window.confirm('Replace the customized text with this approved version?')) return
        update(pin(latest,link.required));setCompare(false)
      }}>Apply v{latest.revision} to draft</Button> : <p>Edit the template to apply this version.</p>}
    </div>}</Read>}
  </li>
}

export function Clauses(props:Props) {
  const {source,links,onChange}=props
  const [picker,setPicker]=useState(false)
  const [error,setError]=useState('')
  const contextId=useId()
  const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:6}}),useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates}))
  const ids=links.map(c=>c.id).sort()
  const choices=source.demo && picker ? samples(source.site).filter(c=>c.kind==='clause' && c.status==='approved' && !ids.includes(c.id)) : []
  function add(item:Item) {
    if (!onChange || links.length>=50) return
    if (ids.includes(item.id)) return setError('This clause is already linked.')
    onChange([...links,pin(item)]);setPicker(false);setError('')
  }
  return <section className="min-w-0 space-y-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold">Linked clauses · {links.length}</h2>
      {onChange && <Button size="sm" variant="outline" disabled={links.length>=50} onClick={()=>{setPicker(!picker);setError('')}}>
        {!picker && <Plus className="mr-1.5 size-4"/>}{picker?'Close library':'Add clause'}</Button>}
    </div>
    <p className="text-muted-foreground">Clauses follow the main text in this order. Optional clauses can be excluded when starting a contract.</p>
    {picker && onChange && <div className="space-y-3 rounded-lg border p-4">
      {source.demo ? <div className="flex flex-wrap gap-2">
        {!choices.length && <p>All approved sample clauses are linked.</p>}
        {choices.map(c=><Button key={c.id} variant="outline" size="sm" onClick={()=>add(c)}>Link {c.title}</Button>)}
      </div> :
        <LibraryView source={source} kind="clause" body="" onLink={add}/>}
      {error && <p role="alert">{error}</p>}
    </div>}
    {!links.length ? <p>No clauses linked yet.</p> : <Read<Head[]> key={ids.join(':')} load={async()=>source.demo
      ? {data:samples(source.site).filter(c=>ids.includes(c.id))} : clauseHeads(source,ids)}>
      {heads=><DndContext id={contextId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={({active,over})=>{
        if (!onChange || !over || active.id===over.id) return
        const from=links.findIndex(c=>c.id===active.id),to=links.findIndex(c=>c.id===over.id)
        if (from>=0 && to>=0) onChange(arrayMove(links,from,to))
      }}>
        <SortableContext items={links} strategy={verticalListSortingStrategy}>
          <ol aria-label="Linked clauses" className={documentListShellClassName('divide-y')}>
            {links.map((link,index)=><ClauseRow key={link.id} {...props} index={index} head={heads.find(c=>c.id===link.id)}/>)}
          </ol>
        </SortableContext>
      </DndContext>}
    </Read>}
  </section>
}