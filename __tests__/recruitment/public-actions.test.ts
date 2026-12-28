/** @jest-environment node */
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { submitApplication, withdrawContact } from '@/app/jobs/actions'
import { randomBytes } from 'node:crypto'
import { loadEmployer, loadJob } from '@/app/jobs/public-data'

jest.mock('server-only', () => ({}))
jest.mock('next/headers', () => ({ cookies: jest.fn() }))
jest.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found') } }))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))

const rpc = jest.fn()
const target = {
  slug: 'studio', job: 'writer', revision: 'a93897d1-2378-4c94-9800-0e813aa2203b',
  portal: 'a20929b2-5912-464f-af4d-c359865e5c66', request: 'b15752c3-ed4f-477d-92ba-e565209a2521',
}
const spontaneous = { ...target, job: null, revision: null }
const job = { slug: target.job, revision: target.revision, open: true, title: 'Writer', description: 'Write', location: 'Remote' }
const employer = {
  slug: target.slug, name: 'Studio', about: '', notice: 'Notice', revision: target.portal, talent: true, jobs: [job],
}

function form() {
  const data = new FormData()
  data.set('name', ' Test Applicant ')
  data.set('email', 'test@example.org')
  data.set('resume', ' Plain text\nresume ')
  data.set('ack', 'on')
  return data
}

beforeEach(() => {
  jest.clearAllMocks()
  rpc.mockReset().mockResolvedValue({ data: true, error: null })
  jest.mocked(createClient).mockResolvedValue({ rpc })
  jest.mocked(cookies).mockResolvedValue({ get: () => undefined } as unknown as Awaited<ReturnType<typeof cookies>>)
})

it('uses only the public snapshot for the requested employer, without private fields', async () => {
  rpc.mockResolvedValue({ data: { ...employer, candidates: ['private'], jobs: [{ ...job, notes: 'internal' }] } })
  await expect(loadEmployer('studio')).resolves.toEqual(employer)
  expect(rpc).toHaveBeenCalledWith('recruitment_public', { p_slug: 'studio' })
  expect(createClient).toHaveBeenCalledWith()
})

it('fails closed on a missing, mismatched or malformed snapshot and hides provider errors', async () => {
  rpc.mockResolvedValueOnce({ data: null })
  await expect(loadEmployer('studio')).rejects.toThrow('not found')
  rpc.mockResolvedValueOnce({ data: { ...employer, slug: 'another' } })
    .mockResolvedValueOnce({ data: { ...employer, jobs: [{ ...job, open: 'false' }] } })
    .mockResolvedValueOnce({ error: { message: 'private' } })
    .mockRejectedValueOnce(new Error('private'))
  for (let i = 0; i < 4; i++) await expect(loadEmployer('studio')).rejects.toThrow('Jobs are temporarily unavailable.')
})

it('limits demo reads to published openings, never live data, private fields or submissions',async()=>{
  jest.mocked(cookies).mockResolvedValue({get:()=>({value:'demo-habituall'})} as unknown as Awaited<ReturnType<typeof cookies>>)
  const sample=await loadEmployer('demo')
  expect(sample.preview).toBe(true)
  expect(sample.jobs.map(job=>job.slug)).toEqual(['support','operations','community'])
  expect(sample.jobs.find(job=>job.slug==='community')?.open).toBe(false)
  expect(sample.jobs[0]).not.toHaveProperty('branch')
  expect(sample.jobs[0]).not.toHaveProperty('department')
  await expect(loadEmployer('studio')).rejects.toThrow('not found')
  for (const jobSlug of ['team-lead','training','service']) {
    await expect(loadJob({siteSlug:'demo',jobSlug})).rejects.toThrow('not found')
  }
  await expect(submitApplication({...target,slug:'demo',job:'support'},'ready',form())).resolves.toBe('unavailable')
  expect(createClient).not.toHaveBeenCalled()
})

it('blocks live reads and direct submissions with any nonempty demo cookie, even stale ones', async () => {
  const get = jest.fn(() => ({ value: 'stale' }))
  jest.mocked(cookies).mockResolvedValue({ get } as unknown as Awaited<ReturnType<typeof cookies>>)
  await expect(loadEmployer('studio')).rejects.toThrow('not found')
  await expect(submitApplication(target, 'ready', form())).resolves.toBe('unavailable')
  expect(get).toHaveBeenCalledWith('market_fit_demo_site_id')
  expect(createClient).not.toHaveBeenCalled()
})

it.each(['a', 'Bad', 'abc/', '-a', 'a'.repeat(64)])('rejects invalid site slug %s', async slug => {
  await expect(loadEmployer(slug)).rejects.toThrow('not found')
  await expect(submitApplication({ ...target, slug }, 'ready', form())).resolves.toBe('invalid')
  expect(createClient).not.toHaveBeenCalled()
})

it.each(['apply', 'talent', '', 'a', 'a/b', 'Bad'])('rejects reserved or malformed job slug %s', async slug => {
  await expect(loadJob({ siteSlug: 'studio', jobSlug: slug })).rejects.toThrow('not found')
  await expect(submitApplication({ ...target, job: slug }, 'ready', form())).resolves.toBe('invalid')
  expect(createClient).not.toHaveBeenCalled()
})

it('pins both revisions and reuses the request ID without returning applicant data or errors', async () => {
  rpc.mockRejectedValueOnce(new Error('private'))
  await expect(submitApplication(target, 'ready', form())).resolves.toBe('unavailable')
  await expect(submitApplication(target, 'unavailable', form())).resolves.toBe('received')
  expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1])
  expect(rpc).toHaveBeenCalledWith('recruitment_apply', {
    p_slug: 'studio', p_job: 'writer', p_revision: target.revision, p_portal: target.portal, p_request: target.request,
    p_name: 'Test Applicant', p_email: 'test@example.org', p_resume: 'Plain text\nresume', p_ack: true, p_consent: false,
  })
})

it('requires separate consent for talent and accepts text up to the limits', async () => {
  const data = form()
  await expect(submitApplication(spontaneous, 'ready', data)).resolves.toBe('invalid')
  expect(createClient).not.toHaveBeenCalled()
  data.set('consent', 'on')
  data.set('name', 'a'.repeat(120))
  data.set('resume', 'a'.repeat(6000))
  await expect(submitApplication(spontaneous, 'ready', data)).resolves.toBe('received')
  expect(rpc).toHaveBeenCalledWith('recruitment_apply', expect.objectContaining({
    p_job: null, p_revision: null, p_portal: target.portal, p_consent: true, p_ack: true,
  }))
})

it('validates a private withdrawal code and blocks all demo calls before loading Supabase',async()=>{
  const code=randomBytes(32).toString('hex')
  expect(await withdrawContact('studio','invalid')).toBe(false)
  jest.mocked(cookies).mockResolvedValueOnce({get:()=>({value:'demo'})} as unknown as Awaited<ReturnType<typeof cookies>>)
  expect(await withdrawContact('studio',code)).toBe(false)
  expect(createClient).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({data:true})
  expect(await withdrawContact('studio',code)).toBe(true)
  expect(rpc).toHaveBeenCalledWith('recruitment_withdraw_contact',{p_slug:'studio',p_code:code})
})

it.each([
  ['name', ' '], ['name', 'a'.repeat(121)], ['email', 'no'], ['email', 'a'.repeat(250) + '@test.org'],
  ['resume', ' '], ['resume', 'a'.repeat(6001)], ['ack', 'false'], ['consent', 'false'],
])('validates %s server-side', async (key, value) => {
  const data = form()
  data.set(key, value)
  await expect(submitApplication(target, 'ready', data)).resolves.toBe('invalid')
  expect(createClient).not.toHaveBeenCalled()
})

it('rejects missing acknowledgements, files and ambiguous values', async () => {
  const data = form()
  data.delete('ack')
  await expect(submitApplication(target, 'ready', data)).resolves.toBe('invalid')
  data.set('ack', 'on')
  data.append('email', 'other@example.org')
  await expect(submitApplication(target, 'ready', data)).resolves.toBe('invalid')
  const upload = form()
  upload.set('resume', new Blob(['text']), 'resume.txt')
  await expect(submitApplication(target, 'ready', upload)).resolves.toBe('invalid')
  expect(createClient).not.toHaveBeenCalled()
})

it.each([{ revision: null }, { job: null }, { request: '' }, { portal: 'old' }, { revision: 'bad' }])(
  'rejects invalid publication or request parameters %j', async changes => {
    await expect(submitApplication({ ...target, ...changes }, 'ready', form())).resolves.toBe('invalid')
    expect(createClient).not.toHaveBeenCalled()
  },
)

it.each([{ data: false }, { data: 'true' }, { data: true, error: { message: 'private' } }])(
  'requires an explicit successful RPC response', async result => {
    rpc.mockResolvedValue(result)
    await expect(submitApplication(target, 'ready', form())).resolves.toBe('unavailable')
  },
)