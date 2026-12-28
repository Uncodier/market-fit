'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useState } from 'react'
import { CommerceSearchInput } from '@/app/components/commerce/CommerceSearchInput'
import { ArrowRight, MapPin, Search } from '@/app/components/ui/icons'
import { cn } from '@/lib/utils'
import { PositionLink } from './position-link'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { NativeSelect } from '@/app/components/ui/native-select'
import { Textarea } from '@/app/components/ui/textarea'
import type { Employer, Job } from './public-data'

function SampleForm({notice}:{notice:string}) {
  return <details className="mt-3 text-sm"><summary className="cursor-pointer">Preview application</summary>
    <fieldset disabled className="grid gap-3 p-2">
      <Input aria-label="Full name" placeholder="Full name"/><Input aria-label="Email address" placeholder="Email address"/>
      <Textarea aria-label="Resume" placeholder="Resume (plain text)"/>
      <p className="whitespace-pre-wrap">{notice}</p><label><input type="checkbox"/> I have read the privacy notice.</label>
      <Button disabled>Preview only</Button>
    </fieldset>
  </details>
}

type Listing = Pick<Employer,'name'|'about'|'slug'|'talent'|'notice'|'preview'> & {jobs:Omit<Job,'revision'>[]}

export function EmployerListing({ employer, preview=false }: { employer:Listing; preview?:boolean }) {
  const [search,setSearch]=useState('')
  const [location,setLocation]=useState('')
  const openings=employer.jobs.filter(job=>job.open)
  const locations=[...new Set(openings.map(j=>j.location).filter(Boolean))]
  const base=`/jobs/${employer.slug}`
  const query=search.trim().toLowerCase()
  const rows=openings.filter(j=>(!location || location===j.location) &&
    `${j.title} ${j.description} ${j.location}`.toLowerCase().includes(query))
  const clear=()=>{setSearch('');setLocation('')}
  return <div id="positions" className={cn('relative grid min-w-0 scroll-mt-28 gap-8 [overflow-wrap:anywhere]',
    !preview && (openings.length?'-mt-9':'mt-10'))}>
    {preview && <header className="space-y-3 rounded-2xl bg-muted/40 p-5">
      <h1 className="text-2xl font-bold tracking-tight">Careers at {employer.name}</h1>
      <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">{employer.about}</p>
    </header>}
    {!!openings.length && <div role="search" aria-label="Find a position"
      className={cn('grid min-w-0 gap-3 rounded-3xl border border-border/60 bg-card p-3 shadow-lg shadow-black/5 sm:rounded-full',
        locations.length>1 && 'sm:grid-cols-[minmax(0,1fr)_minmax(12rem,28%)]')}>
      <CommerceSearchInput aria-label="Search positions" placeholder="Search by role or keyword" value={search} onChange={setSearch}
        className="h-12 bg-muted/50 text-base sm:pl-10"/>
      {locations.length>1 && <NativeSelect aria-label="Location" icon={<MapPin size={16}/>} className="h-12 truncate rounded-full border-transparent bg-muted/50 pr-7 text-foreground dark:focus:ring-white dark:[color-scheme:dark]"
        value={location} onChange={e=>setLocation(e.target.value)}>
        <option value="">All locations</option>{locations.map(l=><option key={l}>{l}</option>)}
      </NativeSelect>}
    </div>}
    <div className={cn('grid min-w-0 items-start gap-8 lg:gap-12',employer.talent && !preview && 'lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]')}>
      <section className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-3 text-2xl font-bold tracking-tight">Open positions
            <span aria-live="polite" className="rounded-full bg-muted px-2.5 py-1 text-sm font-semibold tabular-nums">{rows.length}</span>
          </h2>
          {(query || location) && <Button type="button" variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </div>
        {rows.length?<ul className="space-y-3">{rows.map(job=><li key={job.slug}>
          {preview?<article className="space-y-2 rounded-2xl border p-5">
            <h3 className="text-lg font-semibold">{job.title}</h3><p className="text-sm text-muted-foreground">{job.location}</p>
            <p className="whitespace-pre-wrap">{job.description}</p><SampleForm notice={employer.notice}/>
          </article>:<PositionLink base={base} job={job}/>}
        </li>)}</ul>:<div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-4 py-12 text-center text-muted-foreground">
          <Search size={24}/><p role="status">{openings.length?'No positions match these filters.':'There are no open positions right now.'}</p>
        </div>}
        {!preview && employer.about.trim().length>240 && <section className="space-y-3 border-t pt-6">
          <h2 className="text-xl font-bold tracking-tight">About {employer.name}</h2>
          <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">{employer.about}</p>
        </section>}
      </section>
      {employer.talent && <aside className={cn('min-w-0 overflow-hidden rounded-3xl border bg-card shadow-sm',!preview && 'lg:sticky lg:top-28 lg:mt-12')}>
        {!preview && <div className="relative h-36 overflow-hidden bg-muted">
          <Image alt="" src={employer.preview?'/images/jobs/lounge.webp':'/images/auth-prism.webp'} fill unoptimized className="object-cover"/>
        </div>}
        <div className="space-y-3 p-6">
          <h2 className="text-xl font-bold tracking-tight">Interested in future roles?</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">Share your resume so the team can contact you when a suitable position opens.</p>
          {preview?<SampleForm notice={employer.notice}/>:<Button asChild variant="outline" className="mt-2 w-full gap-2"><Link href={`${base}/talent`}>Join the talent pool <ArrowRight size={16}/></Link></Button>}
        </div>
      </aside>}
    </div>
  </div>
}