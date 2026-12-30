'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { TopBarPrimaryActions } from '@/app/components/navigation/topbar-primary-actions'
import { Button } from '@/app/components/ui/button'
import { EmptyState } from '@/app/components/ui/empty-state'
import { ClipboardList, Plus } from '@/app/components/ui/icons'
import { SearchInput } from '@/app/components/ui/search-input'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { Tabs, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/app/components/ui/table'
import { DocumentListHead, DocumentListRow, EntityCell, StatusDot, documentListShellClassName } from '@/app/components/documents/document-list'
import { ViewSelector } from '@/app/components/view-selector'
import { CollectionGroupingBoard } from '@/app/components/ui/collection-grouping-board'
import { groupCollection } from '@/lib/collections/grouping'
import { ContractsWorkspace, Read } from '../workspace'
import { ContractsSkeleton } from '../skeletons'
import { listLibrary } from '../author/library'
import type { Kind, Listing } from '../author/schema'
import type { Source } from '../model'
import { sampleListing } from './demo'

type Row=Listing['rows'][number]
const href=(item:Row)=>`/contracts/templates/${item.id}?revision=${item.revision}`
const label=(item:Row)=>item.status==='approved'?'Approved':'Draft'

function Library({source}:{source:Source}) {
  const params=useSearchParams()
  const router=useRouter()
  const kind:Kind=params?.get('kind')==='clause'?'clause':'template'
  const createLabel=`New ${kind}`
  const board=params?.get('view')==='board'
  const search=(params?.get('q') || '').slice(0,120)
  const page=source.demo ? 0 : Math.min(10000,Math.max(0,Math.floor(Number(params?.get('page')) || 0)))
  function update(changes:Record<string,string>) {
    const url=new URL(window.location.href)
    url.searchParams.delete('page')
    for (const [key,value] of Object.entries(changes)) url.searchParams.set(key,value)
    window.history.replaceState(null,'',url)
  }
  return <>
    {!source.demo && <TopBarPrimaryActions>
      <Button size="sm" className="h-9 gap-2" asChild>
        <NavigationLink href={`/contracts/templates/new?kind=${kind}`} aria-label={createLabel} title={createLabel}>
          <Plus className="size-4 shrink-0" aria-hidden/><span className="hidden sm:inline">{createLabel}</span>
        </NavigationLink>
      </Button>
    </TopBarPrimaryActions>}
    <StickyHeader>
      <div className="flex w-full min-w-0 flex-wrap items-center gap-2 py-2">
        <Tabs value={kind} onValueChange={kind=>update({kind,q:''})}>
          <TabsList aria-label="Library"><TabsTrigger value="template">Templates</TabsTrigger><TabsTrigger value="clause">Clauses</TabsTrigger></TabsList>
        </Tabs>
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
          <SearchInput key={kind} aria-label="Search library" placeholder={`Search ${kind}s`} maxLength={120} value={search} onSearch={q=>update({q})}/>
          <ViewSelector currentView={board?'kanban':'table'} onViewChange={view=>update({view:view==='kanban'?'board':'table',page:String(page)})}/>
        </div>
      </div>
    </StickyHeader>
    <section className="min-w-0 space-y-4 px-4 py-5 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Contract Templates</h1>
        <NavigationLink href="/contracts" className="text-sm text-muted-foreground hover:underline">View contracts</NavigationLink>
      </div>
      <Read<Listing> key={JSON.stringify([kind,page,search])} fallback={<ContractsSkeleton board={board} kind={kind}/>} load={async()=>source.demo
        ? {data:sampleListing(source.site,kind,search)} : listLibrary(source,{kind,page,search})}>
        {({rows,more})=><>
          {!rows.length ? <EmptyState variant="fancy" icon={<ClipboardList/>} title={`No ${kind}s found`}
            description={search?'Try another title.':`Create a reusable ${kind} to get started.`}
            action={search?<Button variant="outline" onClick={()=>update({q:''})}>Clear search</Button>:undefined}/> : board ?
            <CollectionGroupingBoard groups={groupCollection(rows,{value:'status',label:'Status',getValue:label})} getKey={r=>r.id}
              renderCard={row=><NavigationLink href={href(row)} className="block space-y-2 rounded-lg border bg-card p-4 text-sm hover:bg-muted">
                <h2 className="break-words font-medium">{row.title}</h2>
                <p className="text-muted-foreground">v{row.revision}{kind==='template' && ` · ${row.paper_size}`}</p>
              </NavigationLink>}/> :
            <div className={documentListShellClassName()}>
              <Table aria-label={kind==='template'?'Contract templates':'Contract clauses'}>
                <TableHeader><TableRow>
                  <DocumentListHead className="md:w-[42%]">{kind}</DocumentListHead>
                  <DocumentListHead className="w-28 md:w-auto">Status</DocumentListHead>
                  {kind==='template' && <DocumentListHead className="hidden md:table-cell">Page size</DocumentListHead>}
                  <DocumentListHead className="hidden md:table-cell">Updated</DocumentListHead>
                </TableRow></TableHeader>
                <TableBody>{rows.map(row=><DocumentListRow key={row.id} onClick={()=>router.push(href(row))}>
                  <TableCell className="max-md:px-2"><NavigationLink href={href(row)} onClick={e=>e.stopPropagation()}>
                    <EntityCell name={row.title} secondary={`Revision ${row.revision}`} secondaryMono={false}/>
                  </NavigationLink></TableCell>
                  <TableCell><StatusDot label={label(row)} status={row.status==='approved'?'completed':'draft'}/></TableCell>
                  {kind==='template' && <TableCell className="hidden md:table-cell">{row.paper_size}</TableCell>}
                  <TableCell className="hidden md:table-cell">{row.updated_at?.slice(0,10)}</TableCell>
                </DocumentListRow>)}</TableBody>
              </Table>
            </div>}
          {(!!page || more) && <div className="flex items-center justify-end gap-2 text-sm">
            <Button size="sm" variant="outline" disabled={!page} onClick={()=>update({page:String(page-1)})}>Previous</Button>
            Page {page+1}
            <Button size="sm" variant="outline" disabled={!more || page===10000} onClick={()=>update({page:String(page+1)})}>Next</Button>
          </div>}
        </>}
      </Read>
    </section>
  </>
}

export default function TemplatesPage() {
  return <ContractsWorkspace library>{source=><Library source={source}/>}</ContractsWorkspace>
}