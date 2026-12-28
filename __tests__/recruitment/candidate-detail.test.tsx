import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { LayoutProvider } from '@/app/context/LayoutContext'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { CandidateDetail } from '@/app/hr/recruitment/candidate-detail'
import { candidateDemo, recruitmentDemo } from '@/app/hr/recruitment/demo'
import { loadCandidate, recruitmentMembers, reviewSubmission, saveRecruitment } from '@/app/hr/recruitment/actions'
import type { Application } from '@/app/hr/recruitment/model'

jest.mock('@/app/hr/recruitment/actions',()=>({
  loadCandidate:jest.fn(), reviewSubmission:jest.fn(), saveRecruitment:jest.fn(), recruitmentMembers:jest.fn(),
}))
jest.mock('@/app/hr/people-actions',()=>({readBranches:jest.fn(),readOrgDirectory:jest.fn()}))
jest.mock('@/app/employee/actions',()=>({readEmployeePayroll:jest.fn()}))
jest.mock('@/app/context/LocalizationContext',()=>({useLocalization:()=>({t:(key:string)=>key,locale:'en'})}))

const demo=getWorkforceDemo('demo-saas-en-123')!
const scope={site:demo.employees[0].id,actor:demo.employees[1].id}
const rows=recruitmentDemo(demo,{section:'Overview',search:'',page:1}).rows
const [latest,earlier]=rows.filter(r=>r.name==='Robin Ray')
const approved=rows.find(r=>r.offer?.state==='Approved')!

function tab(name:string) {
  fireEvent.mouseDown(screen.getByRole('tab',{name}),{button:0,ctrlKey:false})
}

async function open(row:Application,role:'owner'|'recruiter'='owner',blocked:string[]=[]) {
  const data=candidateDemo(demo,row.candidate,row.id)!
  jest.mocked(loadCandidate).mockResolvedValue({...data,role,rows:[row]})
  render(<LayoutProvider><SWRConfig value={{provider:()=>new Map(),shouldRetryOnError:false}}>
    <CandidateDetail source={{scope}} candidate={row.candidate} application={row.id} canAccess={key=>!blocked.includes(key)}/>
  </SWRConfig></LayoutProvider>)
  await screen.findByRole('heading',{name:row.name})
}

beforeEach(()=>{
  jest.clearAllMocks()
  jest.mocked(recruitmentMembers).mockResolvedValue([])
  jest.mocked(reviewSubmission).mockResolvedValue({history:['Applied','interview'],feedback:['Strong reviewer feedback'],resume:'Selected CV',versions:[]})
})

it('opens activity first, keeps the status and links the correct application in every tab',async()=>{
  await open(earlier)
  const toolbar=screen.getByRole('tablist',{name:'Candidate views'})
  expect(toolbar.closest('[data-toolbar-font]')).toContainElement(screen.getByRole('group',{name:'Application stage'}))
  expect(within(toolbar).getAllByRole('tab').map(t=>t.textContent)).toEqual(['Activity','Applications','Offers','CVs'])
  expect(screen.getByRole('tab',{name:'Activity'})).toHaveAttribute('aria-selected','true')
  expect(screen.queryByRole('link',{name:'Candidates'})).toBeNull()
  expect(await screen.findByText('Strong reviewer feedback')).toBeVisible()
  expect(screen.queryByText('Selected CV')).toBeNull()
  expect(screen.getByRole('link',{name:'Contact'})).toHaveAttribute('href',`mailto:${earlier.email}?subject=Your%20application%20for%20Operations%20coordinator`)
  const url=`/hr/candidates/${earlier.candidate}?application=${latest.id}`
  tab('Applications')
  const list=within(screen.getByRole('navigation',{name:'Candidate submissions'}))
  expect(list.getByRole('link',{name:/Customer support/})).toHaveAttribute('href',url)
  expect(list.getByRole('link',{name:/Operations coordinator/})).toHaveAttribute('aria-current','page')
  tab('CVs')
  expect(await screen.findByText('Selected CV')).toBeVisible()
  expect(screen.getByRole('link',{name:/Customer support/})).toHaveAttribute('href',url+'&tab=cvs')
  tab('Offers')
  expect(await screen.findByText(/No offers for this application/)).toBeVisible()
  expect(screen.getByRole('link',{name:/Customer support/})).toHaveAttribute('href',url+'&tab=offers')
  const sidebar=within(screen.getByRole('complementary',{name:'Candidate details'}))
  expect(sidebar.getByText('Interview')).toBeVisible()
  expect(sidebar.getByText(earlier.email)).toBeVisible()
  expect(sidebar.getByText(earlier.name)).toBeVisible()
  tab('Opening')
  expect(sidebar.getByText('Operations coordinator')).toBeVisible()
  expect(screen.getByRole('tab',{name:'Offers'})).toHaveAttribute('aria-selected','true')
  expect(reviewSubmission).toHaveBeenCalledWith(scope,earlier.id)
  expect(reviewSubmission).not.toHaveBeenCalledWith(scope,latest.id)
})

it('prepares a draft from the header without sending it',async()=>{
  await open(latest)
  fireEvent.click(screen.getByRole('button',{name:'Prepare offer'}))
  expect(screen.getByRole('tab',{name:'Offers'})).toHaveAttribute('aria-selected','true')
  expect(screen.getByLabelText('Rate')).toBeVisible()
  expect(screen.queryByRole('button',{name:'Send offer'})).toBeNull()
  expect(saveRecruitment).not.toHaveBeenCalled()
})

it('uses the stage toolbar for screening and opens the interview form rather than skipping steps',async()=>{
  jest.mocked(saveRecruitment).mockResolvedValue(latest.id)
  await open(latest)
  const stage=within(screen.getByRole('group',{name:'Application stage'}))
  expect(stage.getByRole('button',{name:'Hired'})).toBeDisabled()
  tab('CVs')
  fireEvent.click(stage.getByRole('button',{name:'Interview'}))
  expect(screen.getByRole('tab',{name:'Activity'})).toHaveAttribute('aria-selected','true')
  expect(screen.getByLabelText(/Interview time/)).toBeVisible()
  fireEvent.click(stage.getByRole('button',{name:'Offer'}))
  expect(screen.getByLabelText('Rate')).toBeVisible()
  expect(saveRecruitment).not.toHaveBeenCalled()
  fireEvent.click(stage.getByRole('button',{name:'Screening'}))
  await waitFor(()=>expect(saveRecruitment).toHaveBeenCalledWith(scope,{action:'stage',stage:'Screening',id:latest.id,version:latest.version}))
})

it('exposes secondary actions through the identity menu and keeps the details panel mounted',async()=>{
  await open(latest)
  const sidebar=screen.getByRole('complementary',{name:'Candidate details'})
  fireEvent.keyDown(screen.getByRole('button',{name:'Open menu'}),{key:'Enter'})
  expect(await screen.findByRole('menuitem',{name:'Record another application'})).toBeVisible()
  fireEvent.click(screen.getByRole('menuitem',{name:'View CVs'}))
  expect(await screen.findByText('Selected CV')).toBeVisible()
  expect(screen.getByRole('complementary',{name:'Candidate details'})).toBe(sidebar)
  expect(within(sidebar).getByText(latest.email)).toBeVisible()
})

it('shows offer revisions and requires explicit confirmation of an external send',async()=>{
  const offer=approved.offer!
  jest.mocked(reviewSubmission).mockResolvedValue({feedback:[],resume:'Sample',history:[],versions:[offer,{...offer,state:'Withdrawn'}]})
  jest.mocked(saveRecruitment).mockResolvedValue(approved.id)
  await open(approved)
  tab('Offers')
  const history=within(await screen.findByRole('list',{name:'Offer history'}))
  expect(history.getByText('Approved')).toBeVisible()
  expect(history.getByText('Withdrawn')).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Send offer'}))
  const dialog=within(screen.getByRole('dialog'))
  const draft=dialog.getByRole('link',{name:'Open email draft'})
  expect(decodeURIComponent(draft.getAttribute('href')!)).toContain(`Rate: ${offer.rate} ${offer.currency} / ${offer.unit}`)
  expect(saveRecruitment).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button',{name:'Mark as sent externally'}))
  await waitFor(()=>expect(saveRecruitment).toHaveBeenCalledWith(scope,{action:'send',id:approved.id,version:approved.version,offer:offer.id}))
})

it('does not expose offer actions or blocked sections to a recruiter',async()=>{
  await open({...approved,offer:null},'recruiter',['hrApplications'])
  expect(screen.queryByRole('tab',{name:'Offers'})).toBeNull()
  expect(screen.queryByRole('tab',{name:'Applications'})).toBeNull()
  expect(screen.queryByRole('button',{name:'Send offer'})).toBeNull()
  expect(screen.getByRole('tab',{name:'CVs'})).toBeVisible()
})

it('does not offer contact after withdrawal without consent',async()=>{
  await open({...latest,stage:'Withdrawn',consent:false})
  expect(screen.getByRole('button',{name:'Contact'})).toBeDisabled()
  expect(screen.queryByRole('link',{name:'Contact'})).toBeNull()
})

it('does not compose an offer for an invalid address',async()=>{
  await open({...approved,email:'person@example.org?bcc=other@example.org'})
  expect(screen.getByRole('button',{name:'Send offer'})).toBeDisabled()
  expect(screen.queryByRole('link',{name:'Contact'})).toBeNull()
})

it('keeps demo documents readable without opening email or calling live actions',()=>{
  render(<LayoutProvider><CandidateDetail candidate={approved.candidate} source={{demo}} initialView="CVs"/></LayoutProvider>)
  expect(screen.getByText(/Sample resume/)).toBeVisible()
  expect(screen.getByRole('button',{name:'Contact'})).toBeDisabled()
  expect(screen.getByRole('button',{name:'Send offer'})).toBeDisabled()
  expect(within(screen.getByRole('group',{name:'Application stage'})).getByRole('button',{name:'Hired'})).toBeDisabled()
  tab('Offers')
  expect(screen.getByRole('list',{name:'Offer history'})).toHaveTextContent('Approved')
  expect(reviewSubmission).not.toHaveBeenCalled()
  expect(loadCandidate).not.toHaveBeenCalled()
  expect(saveRecruitment).not.toHaveBeenCalled()
})