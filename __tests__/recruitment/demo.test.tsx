import { fireEvent, render, screen, within } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { getDetailViewNeighbors } from '@/lib/navigation/detail-view-navigation'
import { LayoutProvider } from '@/app/context/LayoutContext'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { demoContracts } from '@/app/hr/contracts/demo'
import { recruitmentDemo } from '@/app/hr/recruitment/demo'
import { RecruitmentWorkspace } from '@/app/hr/recruitment/workspace'
import { CandidateDetail } from '@/app/hr/recruitment/candidate-detail'
import { loadCandidate, loadRecruitment, recruitmentMembers, reviewSubmission, saveRecruitment } from '@/app/hr/recruitment/actions'

jest.mock('@/app/hr/recruitment/actions',()=>({
  loadCandidate:jest.fn(),loadRecruitment: jest.fn(), reviewSubmission: jest.fn(), saveRecruitment: jest.fn(), recruitmentMembers: jest.fn(),
}))
jest.mock('@/app/hr/people-actions',()=>({readBranches:jest.fn(),readOrgDirectory:jest.fn()}))
jest.mock('@/app/employee/actions',()=>({readEmployeePayroll:jest.fn()}))
jest.mock('@/app/context/LocalizationContext',()=>({useLocalization:()=>({t:(key:string)=>key,locale:'en'})}))

function tab(name: string) {
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0, ctrlKey: false })
}

afterEach(() => {
  for (const action of [loadCandidate,loadRecruitment, reviewSubmission, saveRecruitment, recruitmentMembers]) {
    expect(action).not.toHaveBeenCalled()
  }
})

it.each(['demo-saas-en-123','demo-ecom-es-456','demo-habituall'])('shares the %s workforce without changing payroll',site=>{
  const demo=getWorkforceDemo(site)!
  const before=JSON.stringify(demo)
  const data=recruitmentDemo(demo,{section:'Applications',page:1,search:''})
  const hire=data.rows.find(r=>r.stage==='Hired')!
  expect(demoContracts(demo)).toContainEqual(expect.objectContaining({id:hire.contract,employee_id:hire.employee,status:'active'}))
  expect(data.rows.filter(r=>r.candidate===data.rows[0].candidate)).toHaveLength(2)
  expect(data.jobs.filter(j=>j.state==='Open')).toHaveLength(2)
  expect(new Set(data.jobs.map(job => job.branch))).toEqual(new Set(demo.branches.map(branch => branch.id)))
  expect(data.jobs.reduce((total, job) => total + job.filled, 0)).toBe(1)
  expect(data.rows.map(row => row.stage)).toEqual(expect.arrayContaining(['Rejected', 'Withdrawn', 'Declined']))
  expect(data.rows.map(row => row.offer?.state)).toEqual(expect.arrayContaining(['Expired', 'Draft', 'Accepted', 'Declined']))
  expect(data.rows.some(row => row.stage === 'Talent')).toBe(false)
  expect(data.metrics).toMatchObject({ applications: data.total, hires: 1, feedback: 1, scheduled: 1, accepted: 2, sent: 5 })
  expect(JSON.stringify(demo)).toBe(before)
})

it('filters before paging, keeps global metrics, and shows only the latest submission per candidate', () => {
  const demo = getWorkforceDemo('demo-saas-en-123')!
  const filters = { section: 'Overview' as const, search: '', page: 1 }
  const all = recruitmentDemo(demo, filters)
  const candidates = recruitmentDemo(demo, { ...filters, section: 'Candidates' })
  expect(candidates.rows.filter(row => row.name === 'Robin Ray').map(row => row.stage)).toEqual(['Applied'])
  expect(candidates.total).toBe(all.total - 1)
  expect(recruitmentDemo(demo, { ...filters, stage: 'Talent' }).total).toBe(1)
  const query = { ...filters, search: 'Robin', job: all.jobs[1].id, stage: 'Interview' as const }
  const filtered = recruitmentDemo(demo, query)
  expect(filtered.total).toBe(1)
  expect(filtered.metrics).toEqual(all.metrics)
  expect(filtered.counts).toEqual(all.counts)
  expect(recruitmentDemo(demo, { ...query, page: 2 })).toMatchObject({ rows: [], total: 1 })
})

it('opens the demo handoff without live reads or writes',async()=>{
  const demo=getWorkforceDemo('demo-ecom-es-456')!
  const hire = recruitmentDemo(demo, { section: 'Offers', page: 1, search: '' }).rows.find(row => row.employee)!
  render(<LayoutProvider><RecruitmentWorkspace source={{demo}} application={hire.id}/></LayoutProvider>)
  expect(screen.queryByText('New job')).not.toBeInTheDocument()
  expect(await screen.findByText('Open employee')).toHaveAttribute('href',`/employee/${demo.employees[0].id}`)
  expect(screen.getByText('Open contract')).toHaveAttribute('href',`/hr/contracts/demo-contract-${demo.employees[0].id}`)
  fireEvent.click(screen.getByText('Review resume and activity'))
})

it('uses the read-only public preview and excludes every non-open role', () => {
  const demo = getWorkforceDemo('demo-ecom-es-456')!
  const data = recruitmentDemo(demo, { section: 'Jobs', page: 1, search: '' })
  render(<LayoutProvider><RecruitmentWorkspace source={{ demo }} /></LayoutProvider>)
  fireEvent.click(screen.getByText('Preview Jobs'))
  const preview = within(screen.getByRole('dialog'))
  for (const job of data.jobs) {
    if (job.state === 'Open') expect(preview.getByText(job.title)).toBeInTheDocument()
    else expect(preview.queryByText(job.title)).not.toBeInTheDocument()
  }
  fireEvent.click(preview.getAllByText('Preview application')[0])
  expect(preview.getAllByText('Preview only')[0].closest('button')).toBeDisabled()
  expect(preview.queryByRole('link')).not.toBeInTheDocument()
})

it('keeps the overview uncluttered and links to dedicated HR destinations',()=>{
  const demo=getWorkforceDemo('demo-saas-en-123')!
  render(<LayoutProvider><RecruitmentWorkspace source={{demo}}/></LayoutProvider>)
  expect(screen.queryByText(/Read-only demo|Preview Ask/)).toBeNull()
  const nav=within(screen.getByRole('navigation',{name:'Recruitment screens'}))
  for (const name of ['Jobs','Applications','Candidates','Interviews','Offers']) {
    const link=nav.getByRole('link',{name})
    expect(link).toHaveAttribute('href',`/hr/${name.toLowerCase()}`)
    expect(link.querySelector('img')?.src).toContain(`/images/modules/catalog/hr${name}.`)
  }
  const metrics=within(screen.getByRole('region',{name:'Workspace totals'}))
  expect(screen.queryByRole('tab',{name:'Analytics'})).toBeNull()
  expect(metrics.getByRole('link',{name:'View recruitment report'})).toHaveAttribute('href','/dashboard?tab=recruitment')
  expect(metrics.getByRole('link',{name:'Applications'})).toHaveAttribute('href','/hr/applications')
  expect(metrics.getByRole('link',{name:'Upcoming interviews'})).toHaveAttribute('href','/hr/interviews')
  expect(metrics.getByRole('link',{name:'Hires'})).toHaveAttribute('href','/hr/applications?stage=Hired')
  expect(screen.getByRole('button',{name:'Search submissions...'})).toBeInTheDocument()
  expect(screen.getByRole('button',{name:'Filters'})).toBeInTheDocument()
  expect(screen.getByRole('button',{name:'Sort by'})).toBeInTheDocument()
})

it.each(['Overview','Candidates','Interviews','Offers'] as const)('links people and openings separately in %s',initialSection=>{
  const demo=getWorkforceDemo('demo-saas-en-123')!
  const data=recruitmentDemo(demo,{section:initialSection,page:1,search:''})
  const row=data.rows.find(r=>r.job && r.name!=='Robin Ray')!
  const router=useRouter()
  jest.mocked(useRouter).mockReturnValue(router)
  render(<LayoutProvider><RecruitmentWorkspace source={{demo}} initialSection={initialSection}/></LayoutProvider>)
  const tr=screen.getByText(row.name).closest('tr')!
  const links=within(tr).getAllByRole('link')
  expect(links[0]).toHaveAttribute('href',`/hr/candidates/${row.candidate}?application=${row.id}`)
  expect(links[1]).toHaveAttribute('href',`/hr/jobs/${row.job}`)
  fireEvent.click(tr)
  const href=jest.mocked(router.push).mock.calls.at(-1)![0]
  expect(href).toContain(`/hr/candidates/${row.candidate}?application=${row.id}&detailView=`)
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('keeps the selected application when moving from the board to a profile with multiple openings',()=>{
  const demo=getWorkforceDemo('demo-saas-en-123')!
  const [latest,earlier]=recruitmentDemo(demo,{section:'Applications',page:1,search:'Robin'}).rows
  const {rerender}=render(<LayoutProvider><RecruitmentWorkspace source={{demo}} initialSection="Applications"/></LayoutProvider>)
  const column=within(screen.getByRole('region',{name:'Interview'}))
  expect(column.getByRole('link',{name:'Robin Ray'})).toHaveAttribute('href',`/hr/candidates/${earlier.candidate}?application=${earlier.id}`)
  const card=within(column.getByRole('link',{name:'Robin Ray'}).closest('article')!)
  expect(card.getByRole('link',{name:'Operations coordinator'})).toHaveAttribute('href',`/hr/jobs/${earlier.job}`)
  const profile=(application?:string)=><LayoutProvider><CandidateDetail source={{demo}} candidate={earlier.candidate} application={application}/></LayoutProvider>
  rerender(profile(earlier.id))
  expect(screen.getByRole('heading',{name:'Robin Ray'})).toBeInTheDocument()
  expect(screen.getByRole('heading',{name:'Operations coordinator'}).querySelector('a')).toHaveAttribute('href',`/hr/jobs/${earlier.job}`)
  expect(within(screen.getByRole('navigation',{name:'Candidate submissions'})).getAllByRole('link')).toHaveLength(2)
  rerender(profile())
  expect(screen.getByRole('heading',{name:'Customer support specialist'}).querySelector('a')).toHaveAttribute('href',`/hr/jobs/${latest.job}`)
  rerender(profile(demo.employees[0].id))
  expect(screen.getByRole('alert')).toHaveTextContent('Candidate unavailable')
  expect(screen.queryByText('Robin Ray')).toBeNull()
})

it('does not link to inaccessible profiles or openings and preserves the authorized review dialog',()=>{
  const demo=getWorkforceDemo('demo-saas-en-123')!
  render(<LayoutProvider><RecruitmentWorkspace source={{demo}} initialSection="Interviews" canAccess={key=>!['hrCandidates','hrJobs'].includes(key)}/></LayoutProvider>)
  const row=screen.getByText('Sam Bell').closest('tr')!
  expect(within(row).queryByRole('link')).toBeNull()
  fireEvent.click(row)
  expect(screen.getByRole('dialog')).toHaveTextContent('Sam Bell')
})

it('renders a non-draggable stage board and dedicated lists', () => {
  const demo = getWorkforceDemo('demo-saas-en-123')!
  const view=(section:'Applications'|'Candidates'|'Offers')=><LayoutProvider><RecruitmentWorkspace key={section} initialSection={section} source={{demo}}/></LayoutProvider>
  const {container,rerender}=render(view('Applications'))
  const toolbar=container.querySelector('[data-list-toolbar]')!
  expect(toolbar.querySelector('[aria-label="Group by"]')).not.toBeNull()
  expect(toolbar.querySelector('[data-inline-selector="view"]')).not.toBeNull()
  expect(within(screen.getByRole('region', { name: 'Applied' })).getByText('Robin Ray')).toBeInTheDocument()
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Board view' }))
  fireEvent.click(screen.getByRole('button', { name: 'Table view' }))
  expect(screen.getByRole('table', { name: 'Applications' })).toBeInTheDocument()
  rerender(view('Candidates'))
  const candidates = within(screen.getByRole('table', { name: 'Candidates' }))
  expect(candidates.getAllByText('Robin Ray')).toHaveLength(1)
  expect(candidates.getByText('Talent pool')).toBeInTheDocument()
  rerender(view('Offers'))
  const offers = within(screen.getByRole('table', { name: 'Offers' }))
  expect(offers.getByText('Expired')).toBeInTheDocument()
  expect(offers.getByText('Draft')).toBeInTheDocument()
})

it('shows active appointments only and allows month browsing without scheduling', () => {
  const demo = getWorkforceDemo('demo-habituall')!
  render(<LayoutProvider><RecruitmentWorkspace initialSection="Interviews" source={{ demo }} /></LayoutProvider>)
  const table = within(screen.getByRole('table', { name: 'Interviews' }))
  expect(table.getAllByText('Sam Bell')).toHaveLength(1)
  expect(table.getByText('Feedback due')).toBeInTheDocument()
  expect(table.getByText('Feedback recorded · 4/5')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Table view' }))
  fireEvent.click(screen.getByRole('button', { name: 'Calendar view' }))
  const calendar = within(screen.getByRole('region', { name: 'Interview calendar' }))
  const month = calendar.getByRole('heading').textContent
  fireEvent.click(calendar.getByRole('button', { name: 'Next month' }))
  expect(calendar.getByRole('heading').textContent).not.toBe(month)
  fireEvent.click(calendar.getByRole('button', { name: 'Previous month' }))
  expect(calendar.getByRole('heading').textContent).toBe(month)
})

it('opens each job from the filtered list and registers the displayed order for detail navigation',()=>{
  const demo=getWorkforceDemo('demo-saas-en-123')!
  const {jobs}=recruitmentDemo(demo,{section:'Jobs',page:1,search:''})
  const router=useRouter()
  jest.mocked(useRouter).mockReturnValue(router)
  render(<LayoutProvider><RecruitmentWorkspace initialSection="Jobs" source={{demo}}/></LayoutProvider>)
  tab('Open')
  expect(screen.queryByText(jobs[2].title)).toBeNull()
  const path=`/hr/jobs/${jobs[0].id}`
  const link=screen.getByRole('link',{name:jobs[0].title})
  expect(link).toHaveAttribute('href',path)
  fireEvent.click(link)
  const href=jest.mocked(router.push).mock.calls.at(-1)![0]
  const key=new URL(href,'https://example.test').searchParams.get('detailView')!
  expect(getDetailViewNeighbors(demo.siteId,path,key)?.next).toContain(`/hr/jobs/${jobs[1].id}`)
  expect(getDetailViewNeighbors(demo.siteId,`/hr/jobs/${jobs[1].id}`,key)?.next).toBeNull()
})

it('scopes every job tab, metrics, candidates with multiple submissions and the empty state',()=>{
  const demo=getWorkforceDemo('demo-ecom-es-456')!
  const {jobs}=recruitmentDemo(demo,{section:'Jobs',page:1,search:''})
  const job=jobs[1]
  const view=(id:string)=><LayoutProvider><RecruitmentWorkspace source={{demo}} key={id} opening={id}/></LayoutProvider>
  const {rerender}=render(view(job.id))
  expect(screen.getByRole('heading',{name:job.title})).toBeInTheDocument()
  const details=within(screen.getByRole('complementary',{name:'Job details'}))
  const summary=details.getByRole('tabpanel',{name:'Summary'})
  expect(summary).toHaveTextContent(job.branchName!)
  expect(summary).toHaveTextContent(`${job.capacity-job.filled} of ${job.capacity} positions remaining`)
  expect(screen.queryByText(job.description)).toBeNull()
  tab('Job description')
  expect(details.getByRole('tabpanel',{name:'Job description'})).toHaveTextContent(job.description)
  expect(screen.getByRole('tab',{name:'Overview',selected:true})).toBeVisible()
  expect(screen.queryByRole('tab',{name:'Jobs'})).toBeNull()
  for (const section of ['Applications','Candidates','Interviews','Offers']) {
    tab(section)
    expect(screen.getByRole('table',{name:section})).toBeInTheDocument()
    expect(screen.queryByText('Alex Lake')).toBeNull()
    expect(screen.queryByText(jobs[0].title)).toBeNull()
    if (section!=='Offers') expect(screen.getByText('Robin Ray')).toBeInTheDocument()
    else expect(screen.getByText('Noel Cruz')).toBeInTheDocument()
  }
  tab('Analytics')
  expect(details.getByRole('tab',{name:'Job description',selected:true})).toBeVisible()
  tab('Summary')
  expect(screen.queryByText(job.description)).toBeNull()
  expect(screen.getByRole('region',{name:'Job totals'})).toHaveTextContent('Hires0')
  expect(screen.queryByText(/Talent pool/)).toBeNull()
  rerender(view(jobs[3].id))
  expect(screen.getByRole('region',{name:'Job totals'})).toHaveTextContent('Applications0')
  rerender(view('00000000-0000-4000-8000-000000000000'))
  expect(screen.getByRole('alert')).toHaveTextContent('Job unavailable')
  expect(screen.queryByText('Robin Ray')).toBeNull()
})

it('keeps a job pinned when a user searches, clears filters or has blocked screens',()=>{
  const demo=getWorkforceDemo('demo-saas-en-123')!
  const job=recruitmentDemo(demo,{section:'Jobs',page:1,search:''}).jobs[0]
  render(<LayoutProvider><RecruitmentWorkspace source={{demo}} opening={job.id} canAccess={key=>key!=='hrOffers'}/></LayoutProvider>)
  expect(screen.queryByRole('tab',{name:'Offers'})).toBeNull()
  tab('Candidates')
  fireEvent.click(screen.getByRole('button',{name:'Search candidates...'}))
  fireEvent.change(screen.getByRole('textbox',{name:'Search candidates...'}),{target:{value:'no matches'}})
  fireEvent.click(screen.getByRole('button',{name:'Clear filters'}))
  expect(screen.getByText('Alex Lake')).toBeInTheDocument()
  expect(screen.queryByText('Noel Cruz')).toBeNull()
  expect(screen.queryByLabelText('Filter by opening')).toBeNull()
})