import { fireEvent, render, screen } from '@testing-library/react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { peopleDemoSite } from '@/app/hr/live-request'
import { exitDemoMode } from '@/lib/demo-utils'
import { ExitDemoMode } from '@/app/components/commerce/ExitDemoMode'
import Directory from '@/app/jobs/[siteSlug]/page'
import Detail from '@/app/jobs/[siteSlug]/[jobSlug]/page'
import Apply from '@/app/jobs/[siteSlug]/[jobSlug]/apply/page'
import Talent from '@/app/jobs/[siteSlug]/talent/page'

jest.unmock('next/image')
jest.mock('server-only', () => ({}))
jest.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found') }, usePathname: jest.fn() }))
jest.mock('next/link', () => function Link({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href}>{children}</a>
})
jest.mock('@/app/hr/live-request', () => ({ peopleDemoSite:jest.fn(),hasPeopleDemoCookie: async () => false }))
jest.mock('@/lib/demo-utils', () => ({ isDemoModeActive: () => true, exitDemoMode: jest.fn() }))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/app/components/ui/button', () => ({
  Button: ({ asChild, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean }) =>
    asChild ? children : <button {...props}>{children}</button>,
}))

const rpc = jest.fn()
const route = { siteSlug: 'studio', jobSlug: 'writer' }
const params = Promise.resolve(route)
const opening = {
  slug: 'writer', title: 'Writer', location: 'Remote', description: 'Write <b>stories</b>.',
  revision: '67fc0a1c-9780-4560-a8d3-646aa386893b', open: true,
}
const closed = { ...opening, slug: 'editor', title: 'Editor', open: false }
const employer = {
  slug: 'studio', name: 'Studio', about: 'About the studio', notice: 'We review resumes for recruitment.',
  revision: '4c38847d-9bdd-43e4-b014-9ca903fdf46a', talent: true, jobs: [opening, closed],
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(peopleDemoSite).mockResolvedValue(undefined)
  rpc.mockReset().mockResolvedValue({ data: employer })
  jest.mocked(createClient).mockResolvedValue({ rpc })
})

it('opens the public job, employer and read-only application for the selected demo only',async()=>{
  jest.mocked(peopleDemoSite).mockResolvedValue('demo-habituall')
  const demo={params:Promise.resolve({siteSlug:'demo',jobSlug:'support'})}
  const {rerender,container}=render(await Detail(demo))
  expect(screen.getByRole('heading',{name:'Customer support specialist'})).toBeVisible()
  expect(screen.getByRole('heading',{name:'What you’ll do'})).toBeVisible()
  expect(screen.getByRole('link',{name:/Operations coordinator/})).toHaveAttribute('href','/jobs/demo/operations')
  expect(screen.queryByText('Community coordinator')).toBeNull()
  expect(screen.getByRole('link',{name:'All jobs at Cowork Demo'})).toHaveAttribute('href','/jobs/demo')
  expect(screen.getByRole('link',{name:'Apply for this position'})).toHaveAttribute('href','/jobs/demo/support/apply')
  rerender(await Apply(demo))
  expect(screen.getByLabelText('Full name')).toBeDisabled()
  expect(screen.getByRole('button',{name:'Submit application'})).toBeDisabled()
  expect(container.querySelector('form')).toBeNull()
  rerender(await Directory(demo))
  expect(screen.getByRole('link',{name:/Customer support specialist/})).toHaveAttribute('href','/jobs/demo/support')
  expect(screen.queryByText('Community coordinator')).toBeNull()
  rerender(await Talent(demo))
  expect(screen.getByRole('button',{name:'Submit interest'})).toBeDisabled()
  expect(createClient).not.toHaveBeenCalled()
})

it('lists only open roles and links to talent when enabled', async () => {
  render(await Directory({ params }))
  expect(screen.getByRole('heading', { name: 'Careers at Studio' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Writer/ })).toHaveAttribute('href', '/jobs/studio/writer')
  expect(screen.queryByText('Editor')).toBeNull()
  expect(screen.getByRole('link', { name: /talent pool/ })).toHaveAttribute('href', '/jobs/studio/talent')
})

it('distinguishes an empty employer from a missing portal and disables talent intake', async () => {
  rpc.mockResolvedValue({ data: { ...employer, jobs: [], talent: false } })
  render(await Directory({ params }))
  expect(screen.getByText(/no open positions/)).toBeInTheDocument()
  expect(screen.queryByRole('link')).toBeNull()
  await expect(Talent({ params })).rejects.toThrow('not found')
  await expect(Detail({ params })).rejects.toThrow('not found')
})

it('filters the public snapshot by search and location without another request',async()=>{
  rpc.mockResolvedValueOnce({data:{...employer,jobs:[opening,{...closed,open:true,location:'Office'}]}})
  render(await Directory({params}))
  fireEvent.change(screen.getByLabelText('Location'),{target:{value:'Office'}})
  expect(screen.queryByText('Writer')).toBeNull()
  expect(screen.getByText('Editor')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Search positions'),{target:{value:'unmatched'}})
  expect(screen.getByText('No positions match these filters.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Clear filters'}))
  expect(screen.getByLabelText('Search positions')).toHaveValue('')
  expect(screen.getByLabelText('Location')).toHaveValue('')
  expect(screen.getByText('Writer')).toBeVisible()
  expect(screen.getByText('Editor')).toBeVisible()
  expect(rpc).toHaveBeenCalledTimes(1)
})

it('renders plain text and links to the correct application', async () => {
  render(await Detail({ params }))
  expect(screen.getByText(opening.description)).toBeInTheDocument()
  expect(screen.getByRole('heading',{name:'About Studio'})).toBeVisible()
  expect(screen.queryByRole('heading',{name:'More open positions'})).toBeNull()
  expect(screen.getByRole('link', { name: /Apply/ })).toHaveAttribute('href', '/jobs/studio/writer/apply')
})

it('keeps closed details readable but rejects direct application URLs', async () => {
  const editor = { params: Promise.resolve({ ...route, jobSlug: 'editor' }) }
  render(await Detail(editor))
  expect(screen.getByText('Applications closed')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Apply/ })).toBeNull()
  await expect(Apply(editor)).rejects.toThrow('not found')
})

it('requires acknowledgement and separate, initially unchecked future consent for talent', async () => {
  const { container } = render(await Talent({ params }))
  expect(screen.getByText(employer.notice)).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: /privacy notice/ })).toBeRequired()
  const consent = screen.getByRole('checkbox', { name: /future opportunities/ })
  expect(consent).toBeRequired()
  expect(consent).not.toBeChecked()
  expect(screen.getByLabelText('Resume')).toHaveAttribute('maxlength', '6000')
  expect(container.querySelector('input[type=file]')).toBeNull()
})

it('retains the same submission on retry and removes applicant fields on receipt', async () => {
  render(await Apply({ params }))
  const consent = screen.getByRole('checkbox', { name: /future opportunities/ })
  expect(consent).not.toBeRequired()
  expect(consent).not.toBeChecked()
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Test Applicant' } })
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'test@example.org' } })
  fireEvent.change(screen.getByLabelText('Resume'), { target: { value: 'Private resume' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /privacy notice/ }))
  rpc.mockRejectedValueOnce(new Error('private failure')).mockResolvedValueOnce({ data: true })
  const submit = screen.getByRole('button', { name: 'Submit application' })
  fireEvent.click(submit)
  expect(await screen.findByRole('alert')).not.toHaveTextContent('private failure')
  expect(screen.getByLabelText('Resume')).toHaveValue('Private resume')
  expect(screen.getByLabelText('Resume')).toHaveAttribute('readonly')
  fireEvent.click(consent)
  expect(consent).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: /privacy notice/ })).toBeChecked()
  fireEvent.click(submit)
  expect(await screen.findByRole('status')).toHaveTextContent('Your application has been received.')
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[2])
  expect(rpc.mock.calls[1][1]).toMatchObject({
    p_job: opening.slug, p_revision: opening.revision, p_portal: employer.revision, p_request: expect.any(String),
  })
})

it('does not exit demo mode when mounting the public shell', () => {
  jest.mocked(usePathname).mockReturnValue('/jobs/studio/writer/apply')
  render(<ExitDemoMode />)
  expect(exitDemoMode).not.toHaveBeenCalled()
})

it('provides a private withdrawal code only on a consenting submission receipt',async()=>{
  render(await Apply({params}))
  fireEvent.change(screen.getByLabelText('Full name'),{target:{value:'Example Name'}})
  fireEvent.change(screen.getByLabelText('Email address'),{target:{value:'candidate@example.test'}})
  fireEvent.change(screen.getByLabelText('Resume'),{target:{value:'Test resume'}})
  fireEvent.click(screen.getByRole('checkbox',{name:/privacy notice/}))
  fireEvent.click(screen.getByRole('checkbox',{name:/future opportunities/}))
  rpc.mockResolvedValueOnce({data:true})
  fireEvent.click(screen.getByRole('button',{name:'Submit application'}))
  const code=await screen.findByText(/^[a-f0-9]{64}$/)
  expect(rpc.mock.calls[1][1].p_code).toBe(code.textContent)
  expect(screen.getByRole('link',{name:'Manage future contact'})).toHaveAttribute('href','/jobs/studio/privacy')
})