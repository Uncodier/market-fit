import { BoardShape, Pending } from '@/app/components/skeletons/collection-loading'
import { ContractRows } from '@/app/components/skeletons/collection-tables'
import { CrmDetailBody } from '@/app/components/skeletons/crm-detail-body'
import { Skeleton } from '@/app/components/ui/skeleton'
import { ToolbarShape } from '@/app/workspace-preview/ToolbarShape'

type Collection = { kind?: 'agreement' | 'template' | 'clause'; board?: boolean; route?: boolean; demo?: boolean }

export function ContractsSkeleton({ kind = 'agreement', board, route, demo }: Collection) {
  const library = kind !== 'agreement'
  const results = board ? <BoardShape compact={library}/> : <ContractRows kind={kind}/>
  if (library) return <Pending label="Loading contract library">
    {route && <ToolbarShape/>}
    {route ? <div className="space-y-4 px-4 py-5 md:px-8">
      <div className="flex h-7 items-center justify-between gap-2"><Skeleton className="h-6 w-48"/><Skeleton className="h-4 w-24"/></div>
      {results}
    </div> : results}
  </Pending>
  return <Pending label="Loading contracts">
    {route && <ToolbarShape/>}
    {route && !demo && <div className="flex h-9 items-center px-7 md:px-11"><Skeleton className="h-4 w-44"/></div>}
    <div className="space-y-4 py-4">
      {board ? results : <div className="mx-4 md:mx-8">{results}</div>}
      <div className="px-8"><Skeleton className="h-4 w-52 max-w-full"/></div>
    </div>
  </Pending>
}

function TextLines() {
  return <div className="space-y-3">
    <Skeleton className="h-3 w-full"/><Skeleton className="h-3 w-11/12"/><Skeleton className="h-3 w-2/3"/>
  </div>
}

export function ContractPanelSkeleton() {
  return <Pending label="Loading contract information"><div className="py-2"><TextLines/></div></Pending>
}

export function ContractDetailSkeleton({ library = false }: { library?: boolean }) {
  return <Pending label={library ? 'Loading contract template' : 'Loading contract'}>
    <ToolbarShape/>
    <CrmDetailBody>
      {library ? <div className="overflow-hidden rounded-lg border bg-muted/30">
        <div className="flex h-11 items-center justify-between gap-2 border-b bg-card px-4">
          <Skeleton className="h-3 w-24"/><Skeleton className="h-7 w-36"/>
        </div>
        <div className="mx-3 my-4 space-y-7 border bg-card p-[8%] sm:mx-6">
          <Skeleton className="h-6 w-2/3"/><TextLines/><TextLines/><TextLines/>
        </div>
      </div> : <div className="space-y-5">
        <div className="flex h-6 items-center justify-between gap-4"><Skeleton className="h-5 w-36"/><Skeleton className="h-4 w-24"/></div>
        <Skeleton className="h-1.5 w-full rounded-full"/>
        <div className="space-y-3 border-t pt-5"><Skeleton className="h-5 w-24"/><TextLines/></div>
        <div className="space-y-4 border-t pt-5">
          <Skeleton className="h-5 w-20"/>
          {[0,1,2].map(i => <div key={i} className="flex gap-3">
            <Skeleton className="size-4"/><Skeleton className="h-4 w-36"/><Skeleton className="ml-auto h-4 w-20"/>
          </div>)}
        </div>
      </div>}
    </CrmDetailBody>
  </Pending>
}

export function ContractEditorSkeleton() {
  return <Pending label="Loading contract editor">
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <Skeleton className="h-7 w-40"/>
      <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
        <div className="space-y-4">
          <Skeleton className="h-4 w-28"/><Skeleton className="h-10 w-full"/>
          <Skeleton className="h-4 w-20"/><Skeleton className="h-96 w-full"/>
        </div>
        <div className="space-y-5">{[0,1,2,3].map(i => <div key={i} className="space-y-2">
          <Skeleton className="h-4 w-24"/><Skeleton className="h-10 w-full"/>
        </div>)}</div>
      </div>
    </div>
  </Pending>
}