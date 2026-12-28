import 'server-only'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { peopleDemoSite } from '@/app/hr/live-request'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { createClient } from '@/lib/supabase/server'

export const siteSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/)
export const jobSlug = siteSlug.refine(value => !['talent','apply','privacy'].includes(value))

// Keep only public snapshot fields, even if the RPC later adds more data.
const publication = z.object({
  slug: jobSlug,
  title: z.string(),
  description: z.string(),
  location: z.string(),
  revision: z.string().uuid(),
  open: z.boolean(),
})
const portal = z.object({
  slug: siteSlug,
  name: z.string(),
  about: z.string(),
  notice: z.string().trim().min(1),
  revision: z.string().uuid(),
  talent: z.boolean(),
  jobs: z.array(publication),
})

export type Employer = z.infer<typeof portal> & {preview?:true}
export type Job = z.infer<typeof publication>
export type EmployerRoute = { siteSlug: string }
export type JobRoute = EmployerRoute & { jobSlug: string }

export async function loadEmployer(slug: string): Promise<Employer> {
  if (!siteSlug.safeParse(slug).success) notFound()
  const demoSite=await peopleDemoSite()
  if (demoSite) {
    const demo=getWorkforceDemo(demoSite)
    if (!demo) notFound()
    const {recruitmentDemo}=await import('@/app/hr/recruitment/demo')
    const data=recruitmentDemo(demo,{section:'Jobs',page:1,search:''})
    if (!data.portal?.published || data.portal.slug!==slug) notFound()
    const jobs=data.jobs.filter(job=>job.active && (job.state==='Open' || job.state==='Paused'))
      .map(job=>({...job,open:job.state==='Open'}))
    // Apply the same public allowlist as the live RPC before crossing the client boundary.
    return {...portal.parse({...data.portal,jobs}),preview:true}
  }
  let result: { data: unknown; error: unknown }
  try {
    const client = await createClient()
    result = await client.rpc('recruitment_public', { p_slug: slug })
  } catch {
    throw new Error('Jobs are temporarily unavailable.')
  }
  if (!result || result.error) throw new Error('Jobs are temporarily unavailable.')
  if (result.data === null) notFound()
  const parsed = portal.safeParse(result.data)
  if (!parsed.success || parsed.data.slug !== slug) throw new Error('Jobs are temporarily unavailable.')
  return parsed.data
}

export async function loadJob(route: JobRoute) {
  if (!jobSlug.safeParse(route.jobSlug).success) notFound()
  const employer = await loadEmployer(route.siteSlug)
  const job = employer.jobs.find(entry => entry.slug === route.jobSlug)
  if (!job) notFound()
  return { employer, job }
}