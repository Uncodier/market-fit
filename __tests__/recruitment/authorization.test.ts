import { createClient } from '@/lib/supabase/server'
import { hasPeopleDemoCookie } from '@/app/hr/live-request'
import { loadCandidate, loadEmployerProfile, loadPendingReview, loadRecruitment, loadRecruitmentReport, reviewSubmission, saveRecruitment } from '@/app/hr/recruitment/actions'
import { recruitmentDemo } from '@/app/hr/recruitment/demo'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { getNavKeyForPath, isScreenBlocked } from '@/lib/auth/screen-access'
import { destinations } from '@/app/hr/recruitment/destinations'
import { workspaceScreenRoot } from '@/lib/navigation/workspace-screen'

jest.mock('@/lib/supabase/server',()=>({createClient:jest.fn()}))
jest.mock('@/app/hr/live-request',()=>({hasPeopleDemoCookie:jest.fn()}))
const actor='00000000-0000-4000-8000-000000000001'
const site='00000000-0000-4000-8000-000000000002'
const scope={site,actor}
const filters={section:'Applications',search:'',page:1}
const rpc=jest.fn()
const getUser=jest.fn()
beforeEach(()=>{
  jest.resetAllMocks()
  jest.mocked(createClient).mockResolvedValue({auth:{getUser},rpc} as unknown as Awaited<ReturnType<typeof createClient>>)
  getUser.mockResolvedValue({data:{user:{id:actor}}})
})

it('maps the new screen independently of Contracts and Employees',()=>{
  expect(getNavKeyForPath('/hr/recruitment',new URLSearchParams())).toBe('recruitment')
  for (const {key,href} of Object.values(destinations)) {
    const url=new URL(href,'http://localhost')
    expect(getNavKeyForPath(url.pathname,url.searchParams)).toBe(key)
    expect(isScreenBlocked('collaborator',['recruitment'],key)).toBe(true)
  }
  expect(getNavKeyForPath(`/hr/jobs/${actor}`,new URLSearchParams())).toBe('hrJobs')
  expect(workspaceScreenRoot(`/hr/jobs/${actor}`)).toBe('/hr/jobs')
  expect(getNavKeyForPath(`/hr/candidates/${actor}`,new URLSearchParams())).toBe('hrCandidates')
  expect(workspaceScreenRoot(`/hr/candidates/${actor}`)).toBe('/hr/candidates')
})

it.each(['recruitment','reportRecruitment'])('checks %s before reading recruitment analytics',async blocked=>{
  rpc.mockResolvedValueOnce({data:{actor_id:actor,site_id:site,role:'collaborator',location_restricted:false,blocked_screens:[blocked]}})
  await expect(loadRecruitmentReport(scope)).rejects.toThrow('Recruitment report unavailable')
  expect(rpc).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledWith('read_workspace_screen_scope',{p_site_id:site})
})

it('returns only the employer profile for an owner and rejects delegated recruitment access',async()=>{
  const data=recruitmentDemo(getWorkforceDemo('demo-habituall')!,{section:'Jobs',page:1,search:''})
  rpc.mockResolvedValueOnce({data}).mockResolvedValueOnce({data:{...data,role:'recruiter',portal:null}})
  await expect(loadEmployerProfile(scope)).resolves.toEqual(data.portal)
  expect(rpc).toHaveBeenCalledWith('recruitment_workspace',{p_site:site,p_section:'Jobs',p_page:1,p_search:''})
  await expect(loadEmployerProfile(scope)).rejects.toThrow('Employer profile unavailable')
})

it('validates private review filters and never returns contact details or pay in the picker',async()=>{
  const input={pending:'hire',opening:'support',search:' Sample ',page:1}
  await expect(loadPendingReview(scope,{...input,opening:'?'})).rejects.toThrow()
  await expect(loadPendingReview(scope,{...input,pending:'send'})).rejects.toThrow()
  expect(createClient).not.toHaveBeenCalled()
  jest.mocked(hasPeopleDemoCookie).mockResolvedValueOnce(true)
  await expect(loadPendingReview(scope,input)).rejects.toThrow('Preview only')
  const row={name:'Sample',title:'Help',id:actor,slug:'support',version:3,starts:'2027-01-02'}
  rpc.mockResolvedValueOnce({data:{total:1,rows:[{...row,email:'private',rate:100}]}})
  await expect(loadPendingReview(scope,input)).resolves.toEqual({total:1,rows:[row]})
  expect(rpc).toHaveBeenCalledWith('recruitment_pending_review',{p_site:site,p_pending:'hire',p_search:'Sample',p_opening:'support',p_page:1})
})

it('validates candidate and submission identity before requesting a scoped profile',async()=>{
  await expect(loadCandidate(scope,'unknown')).rejects.toThrow()
  await expect(loadCandidate(scope,actor,'invalid')).rejects.toThrow()
  expect(createClient).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({error:{message:'Missing'}})
  await expect(loadCandidate(scope,actor,site)).rejects.toThrow('Recruitment unavailable')
  expect(rpc).toHaveBeenCalledWith('recruitment_candidate_detail',{p_site:site,p_candidate:actor,p_application:site})
})

it('pins the opening across filter changes and never falls back to global results for invalid IDs',async()=>{
  await expect(loadRecruitment(scope,{...filters,opening:'not-a-job'})).rejects.toThrow()
  expect(createClient).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({error:{message:'Restricted'}})
  await expect(loadRecruitment(scope,{...filters,opening:actor,job:site,sort:'oldest'})).rejects.toThrow()
  expect(rpc).toHaveBeenCalledWith('recruitment_workspace',{p_site:site,p_section:'Applications',p_page:1,p_search:'',p_opening:actor,p_sort:'oldest'})
})

it('rejects forged stage changes, demo cookies and stale identities before dispatch',async()=>{
  await expect(saveRecruitment(scope,{action:'stage',id:actor,version:1,stage:'Hired'})).rejects.toThrow()
  await expect(loadRecruitment(scope,{...filters,page:-1})).rejects.toThrow()
  jest.mocked(hasPeopleDemoCookie).mockResolvedValueOnce(true)
  await expect(reviewSubmission(scope,actor)).rejects.toThrow('Preview')
  expect(createClient).not.toHaveBeenCalled()
  await expect(loadRecruitment({site,actor:site},filters)).rejects.toThrow('unavailable')
  getUser.mockResolvedValueOnce({data:{user:{id:actor,is_anonymous:true}}})
  await expect(reviewSubmission(scope,actor)).rejects.toThrow('unavailable')
  expect(rpc).not.toHaveBeenCalled()
})

it('asks for the exact page and never exposes raw errors or extra private fields',async()=>{
  rpc.mockResolvedValueOnce({error:{message:'Restricted'}})
  await expect(loadRecruitment(scope,filters)).rejects.toThrow('Recruitment unavailable')
  expect(rpc).toHaveBeenCalledWith('recruitment_workspace',{p_site:site,p_section:'Applications',p_page:1,p_search:''})
  rpc.mockResolvedValueOnce({data:{resume:'Text',feedback:[],history:[],internal:'Restricted'}})
  await expect(reviewSubmission(scope,actor)).resolves.toEqual({resume:'Text',feedback:[],history:[]})
})