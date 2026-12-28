'use client'

import { use } from 'react'
import { useSearchParams } from 'next/navigation'
import { ContractsWorkspace, Failure, Read } from '../../workspace'
import type { Source } from '../../model'
import { readLibrary } from '../../author/library'
import type { Item } from '../../author/schema'
import { samples } from '../demo'
import { TemplateDetail } from '../detail'

function Detail({source,id}:{source:Source;id:string}) {
  const params=useSearchParams()
  const revision=Number(params?.get('revision'))
  const kind=params?.get('kind')==='clause'?'clause':'template'
  if (id==='new') return source.demo ? <Failure message="Sample templates are read-only."/> :
    <TemplateDetail key={kind} source={source} kind={kind}/>
  return <Read<Item> key={`${id}:${revision}`} load={async()=>{
    if (!source.demo) return readLibrary(source,{id,revision},false)
    const data=samples(source.site).find(item=>item.id===id && item.revision===revision)
    return data ? {data} : {error:'Sample template unavailable.'}
  }}>{item=><TemplateDetail source={source} item={item} kind={item.kind} startEditing={params.get('edit')==='1'}/>}</Read>
}

export default function TemplatePage({params}:{params:Promise<{id:string}>}) {
  const {id}=use(params)
  return <ContractsWorkspace library>{source=><Detail source={source} id={id}/>}</ContractsWorkspace>
}