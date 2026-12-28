import { randomUUID } from 'node:crypto'
import Link from 'next/link'
import { ApplicationForm, ApplicationPreview } from './application-form'
import { ArrowLeft } from '@/app/components/ui/icons'
import type { Employer, Job } from './public-data'

export function Application({ employer, job }: { employer: Employer; job?: Job }) {
  const base = `/jobs/${employer.slug}`
  return <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-6 md:px-8 md:pb-16">
    <header className="space-y-4">
      <Link href={base} className="inline-flex items-center gap-2 text-sm font-medium hover:underline"><ArrowLeft size={16}/>All jobs at {employer.name}</Link>
      <h1 className="text-3xl font-black tracking-tight md:text-4xl">
        {job ? `Apply for ${job.title}` : `Join the talent pool at ${employer.name}`}
      </h1>
      {job ? <Link href={`${base}/${job.slug}`} className="inline-block text-sm underline underline-offset-4">
        Review job details
      </Link> : <p>Tell the team about the roles and locations that interest you. This is not an application for a specific position.</p>}
    </header>
    <div className="rounded-3xl border bg-card p-5 shadow-sm md:p-8">
      {employer.preview ? <ApplicationPreview notice={employer.notice} talent={!job}/> :
        <ApplicationForm key={`${employer.revision}:${job?.revision ?? 'talent'}`}
          notice={employer.notice} target={{
            slug: employer.slug, portal: employer.revision, job: job?.slug ?? null,
            revision: job?.revision ?? null, request: randomUUID(),
          }} />}
    </div>
  </div>
}