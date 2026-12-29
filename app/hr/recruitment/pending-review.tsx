'use client'

import Link from 'next/link'
import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Pagination } from '@/app/components/ui/pagination'
import type { Scope } from '../people-contract'
import { loadPendingReview } from './actions'
import { pendingReviewHref } from './destinations'
import { PendingReviewSkeleton } from './skeletons'
import type { PendingFilters } from './model'

export function PendingReview({scope,initial}:{scope:Scope;initial:PendingFilters}) {
  const [filters,setFilters]=useState(initial)
  const {pending,opening,page}=filters
  const {data,error,mutate}=useSWR(['pending-review',scope,filters],()=>loadPendingReview(scope,filters),{
    revalidateOnFocus:true,shouldRetryOnError:false,
  })
  return <main className="mx-auto w-full max-w-4xl space-y-5 p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold">{pending==='hire'?'Accepted offers awaiting hire':'Hires awaiting a contract'}</h1>
      <Link className="text-sm underline" href="/hr/offers">All offers</Link>
    </div>
    {opening && <p className="text-sm">Opening: {opening}</p>}
    <form className="flex gap-2" onSubmit={event=>{
      event.preventDefault()
      const search=String(new FormData(event.currentTarget).get('search') ?? '').trim()
      setFilters({...filters,search,page:1})
    }}>
      <Input name="search" aria-label="Candidate name" placeholder="Search by candidate name" maxLength={100}/>
      <Button variant="outline">Search</Button>
    </form>
    {error ? <div role="alert">Review unavailable. <Button variant="outline" onClick={()=>void mutate()}>Retry</Button></div>
      : !data ? <PendingReviewSkeleton rowsOnly/> : <>
        {!data.rows.length && <p role="status">No pending reviews match this selection.</p>}
        <ul className="divide-y">{data.rows.map(row=>(
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0 break-words"><h2 className="font-medium">{row.name}</h2>
              <p className="text-sm text-muted-foreground">{row.title} · {row.slug} · Starts {row.starts}</p></div>
            <Button asChild variant="outline"><Link prefetch={false} href={pendingReviewHref(row.id,row.version,pending)}>
              {pending==='hire'?'Review hire':'Review contract'}
            </Link></Button>
          </li>
        ))}</ul>
        <Pagination currentPage={page} totalPages={Math.max(page,Math.ceil(data.total/25))}
          onPageChange={next=>setFilters({...filters,page:next})}/>
      </>}
  </main>
}