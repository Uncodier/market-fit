'use client'

import { use, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ContractsWorkspace, Failure, Read } from '../workspace'
import { ContractDetailSkeleton, ContractEditorSkeleton } from '../skeletons'
import { contractOrigin, contractQuote, readContract } from '../actions'
import { ContractEditor } from '../editor'
import { ContractDetailView } from '../detail'
import { demoContracts } from '../demo'
import { readLibrary } from '../author/library'
import { ClauseOptions } from '../author/options'
import { compose } from '../author/composition'
import type { Item } from '../author/schema'
import { Button } from '@/app/components/ui/button'
import type { ContractDetail, Scope, Source } from '../model'

function StartTemplate({source,template}:{source:Scope;template:Item}) {
  const [excluded,setExcluded]=useState<string[]>([])
  const [ready,setReady]=useState(false)
  if (!ready && template.clauses?.some(link=>!link.required)) return <section className="mx-auto w-full max-w-3xl space-y-5 p-5">
    <h1 className="break-words text-xl font-semibold">{template.title}</h1>
    <ClauseOptions item={template} excluded={excluded} onChange={setExcluded}/>
    <p className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border p-4 text-sm">{compose(template,excluded)}</p>
    <Button onClick={()=>setReady(true)}>Continue to contract</Button>
  </section>
  return <ContractEditor source={source} template={{...template,clauses:template.clauses?.filter(c=>c.required || !excluded.includes(c.id))}}/>
}

function Document({ source, id }: { source:Source; id:string }) {
  const [reload, setReload] = useState(0)
  const [reviewRevision,setReviewRevision]=useState<number>()
  function reloadContract(revision?:number) {
    setReviewRevision(revision)
    setReload(n=>n+1)
  }
  const params = useSearchParams()
  const quote = params?.get('quote')
  const review = !source.demo && params.has('review') ? params.getAll('review') : undefined
  if (id === 'new') {
    if (source.demo) return <Failure message="Sample contracts are read-only."/>
    if (params.has('template')) {
      const item={id:params.get('template') || '',revision:Number(params.get('revision'))}
      return <Read key={JSON.stringify(item)} fallback={<ContractEditorSkeleton/>} load={()=>readLibrary(source,item,true)}>
        {template=>template.kind==='template' && template.status==='approved'
          ? <StartTemplate source={source} template={template}/> : <Failure message="Choose an approved template."/>}
      </Read>
    }
    if (quote != null) return <Read key={quote} fallback={<ContractEditorSkeleton/>} load={() => contractQuote(source,quote)}>
      {data => <ContractEditor source={source} quote={{...data,id:quote}}/>}
    </Read>
    const origin = (['lead','deal','subscription'] as const).find(key => params?.has(key))
    if (origin) {
      const reference = params.get(origin) || ''
      return <Read key={`${origin}:${reference}`} fallback={<ContractEditorSkeleton/>} load={() => contractOrigin(source,origin,reference)}>
        {data => <ContractEditor source={source} origin={data}/>}
      </Read>
    }
    return <ContractEditor source={source}/>
  }
  return <Read<ContractDetail> key={`${reload}:${JSON.stringify(review)}`} fallback={<ContractDetailSkeleton/>} load={async () => {
    if (!source.demo) return readContract(source,id)
    const data = (await demoContracts(source.site)).find(row => row.id === id)
    return data ? { data } : { error:'Sample contract unavailable.' }
  }}>{row => review && !reload && (review.length!==1 || review[0]!==String(row.revision) || row.progress)
    ? <Failure message="This review link is no longer current. Reopen the agreement from Contracts."/>
    : <ContractDetailView source={source} row={row} refresh={()=>reloadContract()}
      openReview={reloadContract} reviewRevision={reviewRevision ?? (review && !reload ? row.revision : undefined)}/>}</Read>
}

export default function ContractPage({ params }: { params:Promise<{id:string}> }) {
  const { id } = use(params)
  const review=useSearchParams().getAll('review')
  return <ContractsWorkspace fallback={id === 'new' ? <ContractEditorSkeleton/> : <ContractDetailSkeleton/>}>
    {source => <Document source={source} key={`${id}:${JSON.stringify(review)}`} id={id}/>}
  </ContractsWorkspace>
}