'use server'

import { z } from 'zod'
import { hasPeopleDemoCookie } from '@/app/hr/live-request'
import { createClient } from '@/lib/supabase/server'
import { jobSlug, siteSlug } from './public-data'

const withdrawalCode=z.string().trim().regex(/^[a-f0-9]{64}$/)

export async function withdrawContact(slug:unknown, raw:unknown) {
  const employer=siteSlug.safeParse(slug)
  const code=withdrawalCode.safeParse(raw)
  if (!employer.success || !code.success) return false
  try {
    if (await hasPeopleDemoCookie()) return false
    const client=await createClient()
    const {data,error}=await client.rpc('recruitment_withdraw_contact',{p_slug:employer.data,p_code:code.data})
    return !error && data===true
  } catch { return false }
}

const targetSchema = z.object({
  slug: siteSlug,
  portal: z.string().uuid(),
  request: z.string().uuid(),
  withdrawal: withdrawalCode.optional(),
  job: jobSlug.nullable(),
  revision: z.string().uuid().nullable(),
}).strict().refine(target => (target.job === null) === (target.revision === null))

const fields = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().max(254).email(),
  resume: z.string().trim().min(1).max(6000),
  ack: z.literal('on'),
  consent: z.literal('on').nullable(),
})

export type ApplicationTarget = z.infer<typeof targetSchema>
export type ApplicationState = 'ready' | 'invalid' | 'unavailable' | 'received'

export async function submitApplication(
  target: ApplicationTarget, _previous: ApplicationState, form: FormData,
): Promise<ApplicationState> {
  const destination = targetSchema.safeParse(target)
  if (!destination.success || !(form instanceof FormData)) return 'invalid'
  const { slug, job, revision, portal, request } = destination.data
  const seen = new Set<string>()
  for (const [key, value] of form.entries()) {
    if (typeof value !== 'string' || seen.has(key) || !Object.hasOwn(fields.shape, key)) return 'invalid'
    seen.add(key)
  }
  const values = fields.safeParse({
    name: form.get('name'), email: form.get('email'), resume: form.get('resume'),
    consent: form.get('consent'), ack: form.get('ack'),
  })
  if (!values.success || (job === null && !values.data.consent)) return 'invalid'
  const { name, email, resume, consent, ack } = values.data

  try {
    if (await hasPeopleDemoCookie()) return 'unavailable'
    const client = await createClient()
    // The RPC checks current publication, intake and both displayed revisions atomically.
    const { data, error } = await client.rpc('recruitment_apply', {
      p_slug: slug, p_job: job, p_revision: revision, p_portal: portal, p_request: request,
      p_name: name, p_email: email, p_resume: resume, p_consent: consent === 'on', p_ack: ack === 'on',
      ...(consent==='on' && destination.data.withdrawal && {p_code:destination.data.withdrawal}),
    })
    return !error && data === true ? 'received' : 'unavailable'
  } catch {
    return 'unavailable'
  }
}