import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { RecruitmentScreen } from '@/app/hr/recruitment/screen'
import { loadPendingReview, loadRecruitment, saveRecruitment } from '@/app/hr/recruitment/actions'
import { recruitmentDemo } from '@/app/hr/recruitment/demo'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { readBranches } from '@/app/hr/people-actions'
import { LayoutProvider } from '@/app/context/LayoutContext'

const site='00000000-0000-4000-8000-000000000001'
const actor='00000000-0000-4000-8000-000000000002'
const id='00000000-0000-4000-8000-000000000003'
const row={id,name:'Sample',slug:'support',title:'Support',version:3,starts:'2027-01-01'}
const mockReplace=jest.fn()
jest.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams(location.search),useRouter:()=>({push:jest.fn(),replace:mockReplace}),usePathname:()=>'/hr/offers'}))
jest.mock('@/app/context/SiteContext',()=>({useSite:()=>({currentSite:{id:site},requestScope:{siteId:site,actorId:actor}})}))
jest.mock('@/app/context/ScreenAccessContext',()=>({useScreenAccess:()=>({isReady:true,canAccessNavKey:()=>true})}))
jest.mock('@/app/context/LocalizationContext',()=>({useLocalization:()=>({t:(key:string)=>key,locale:'en'})}))
jest.mock('@/app/hr/recruitment/actions',()=>({loadPendingReview:jest.fn(),loadRecruitment:jest.fn(),saveRecruitment:jest.fn()}))
jest.mock('@/app/hr/people-actions',()=>({readBranches:jest.fn(),readOrgDirectory:jest.fn()}))
jest.mock('@/app/employee/actions',()=>({readEmployeePayroll:jest.fn()}))
jest.mock('@/lib/demo-utils',()=>({...jest.requireActual('@/lib/demo-utils'),getDemoSiteId:()=>null}))
beforeEach(()=>jest.clearAllMocks())
afterEach(()=>window.history.replaceState(null,'','/hr/offers'))

it.each(['hire','contract'])('keeps %s selection in the private workspace and opens an exact version',async pending=>{
  window.history.replaceState(null,'',`/hr/offers?pending=${pending}&opening=support`)
  jest.mocked(loadPendingReview).mockResolvedValue({total:1,rows:[row]})
  render(<RecruitmentScreen section="Offers"/>)
  const link=await screen.findByRole('link',{name:`Review ${pending}`})
  expect(link).toHaveAttribute('href',`/hr/offers?application=${id}&stage=${pending==='hire'?'Offer':'Hired'}&review=${pending}&version=3`)
  fireEvent.change(screen.getByLabelText('Candidate name'),{target:{value:'Sample'}})
  fireEvent.click(screen.getByRole('button',{name:'Search'}))
  await waitFor(()=>expect(loadPendingReview).toHaveBeenLastCalledWith({site,actor},{pending,opening:'support',page:1,search:'Sample'}))
  expect(location.search).not.toContain('Sample')
  expect(saveRecruitment).not.toHaveBeenCalled()
})

it.each(['pending=hire&pending=contract','pending=hire&opening=Invalid','pending=contract&stage=Offer',
  `review=hire&application=${id}&stage=Hired&version=3`])('rejects conflicting selection %s without broadening the query',query=>{
  window.history.replaceState(null,'',`/hr/offers?${query}`)
  render(<RecruitmentScreen section="Offers"/>)
  expect(screen.getByRole('alert')).toHaveTextContent('Review unavailable')
  expect(loadPendingReview).not.toHaveBeenCalled()
  expect(loadRecruitment).not.toHaveBeenCalled()
})

it('continues to the next contract revision only after a verified hire, without assigning terms',async()=>{
  window.history.replaceState(null,'',`/hr/offers?application=${id}&stage=Offer&review=hire&version=3`)
  const demo=getWorkforceDemo('demo-ecom-es-456')!
  const data=recruitmentDemo(demo,{section:'Overview',page:1,search:''})
  const accepted=data.rows.find(r=>r.stage==='Offer' && r.offer?.state==='Accepted')!
  jest.mocked(loadRecruitment).mockResolvedValue({...data,role:'owner',rows:[{...accepted,id,version:3}]})
  jest.mocked(readBranches).mockResolvedValue(demo.branches)
  jest.mocked(saveRecruitment).mockResolvedValueOnce(id)
  render(<LayoutProvider><RecruitmentScreen section="Offers"/></LayoutProvider>)
  fireEvent.change(await screen.findByLabelText('Employee match'),{target:{value:'new'}})
  fireEvent.change(screen.getByLabelText(/Re-enter the email/),{target:{value:accepted.email}})
  fireEvent.click(screen.getByLabelText(/I verified the identity/))
  const button=screen.getByRole('button',{name:'Confirm hire'})
  await waitFor(()=>expect(button).not.toBeDisabled())
  expect(mockReplace).not.toHaveBeenCalled()
  fireEvent.click(button)
  await waitFor(()=>expect(mockReplace).toHaveBeenCalledWith(`/hr/offers?application=${id}&stage=Hired&review=contract&version=4`))
  expect(saveRecruitment).toHaveBeenCalledTimes(1)
  expect(saveRecruitment).toHaveBeenCalledWith({site,actor},expect.objectContaining({action:'hire',id,version:3}))
})

it('does not open a stale application for confirmation',async()=>{
  window.history.replaceState(null,'',`/hr/offers?application=${id}&stage=Offer&review=hire&version=3`)
  const data=recruitmentDemo(getWorkforceDemo('demo-ecom-es-456')!,{section:'Overview',page:1,search:''})
  const accepted=data.rows.find(r=>r.offer?.state==='Accepted')!
  jest.mocked(loadRecruitment).mockResolvedValue({...data,role:'owner',rows:[{...accepted,id,version:4}]})
  render(<RecruitmentScreen section="Offers"/>)
  expect(await screen.findByRole('alert')).toHaveTextContent('no longer current')
  expect(screen.queryByRole('button',{name:'Confirm hire'})).toBeNull()
  expect(saveRecruitment).not.toHaveBeenCalled()
})