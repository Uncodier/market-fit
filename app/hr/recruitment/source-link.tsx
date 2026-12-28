'use client'

import Link from 'next/link'
import useSWR from 'swr'
import type { PeopleSource } from '../demo-people'
import { hiringSource } from './actions'
import { recruitmentDemo } from './demo'

export function HiringSource({source,employee,contract=null}:{source:PeopleSource;employee:string;contract?:string|null}) {
  const { demo,scope }=source
  const {data,error}=useSWR(scope?['hiring-source',scope,employee,contract]:null,()=>hiringSource(scope,employee,contract),
    {shouldRetryOnError:false,revalidateOnFocus:true})
  const id=demo?recruitmentDemo(demo,{section:'Offers',search:'',page:1}).rows.find(row=>
    row.employee===employee && (!contract || row.contract===contract))?.id:data
  if (!id || error) return null
  return <Link prefetch={false} className="text-sm underline underline-offset-4" href={`/hr/recruitment?application=${id}`}>
    {contract?'Source application':'Latest hiring application'}
  </Link>
}