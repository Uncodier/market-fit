import '@testing-library/jest-dom'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { SWRConfig } from 'swr'
import { loadRecruitment } from '@/app/hr/recruitment/actions'
import { LayoutProvider } from '@/app/context/LayoutContext'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { recruitmentDemo } from '@/app/hr/recruitment/demo'
import { Jobs } from '@/app/hr/recruitment/collections'
import { JobDetail } from '@/app/hr/recruitment/job-detail'
import { RecruitmentWorkspace } from '@/app/hr/recruitment/workspace'
import type { Opening } from '@/app/hr/recruitment/model'

jest.mock('@/app/hr/recruitment/actions',()=>({loadRecruitment:jest.fn(),saveRecruitment:jest.fn()}))
jest.mock('@/app/hr/people-actions',()=>({readBranches:jest.fn(),readOrgDirectory:jest.fn()}))
jest.mock('@/app/employee/actions',()=>({readEmployeePayroll:jest.fn()}))
jest.mock('@/app/context/LocalizationContext',()=>({useLocalization:()=>({t:(key:string)=>key,locale:'en'})}))

const demo=getWorkforceDemo('demo-habituall')!
const data=recruitmentDemo(demo,{section:'Jobs',page:1,search:''})
const job=data.jobs[0]
const status=()=>within(screen.getByRole('group',{name:'Job status'}))

it.each(['Overview','Jobs'] as const)('routes offline %s and its toolbar to HR settings instead of a settings dialog',async section=>{
  const router=useRouter()
  jest.mocked(useRouter).mockReturnValue(router)
  jest.mocked(loadRecruitment).mockResolvedValueOnce({...data,portal:null})
  const scope={site:job.id,actor:job.revision}
  render(<LayoutProvider><SWRConfig value={{provider:()=>new Map()}}>
    <RecruitmentWorkspace source={{scope}} initialSection={section}/>
  </SWRConfig></LayoutProvider>)
  expect(await screen.findByRole('link',{name:'Settings → Human resources'})).toHaveAttribute('href','/settings?tab=hr')
  fireEvent.click(screen.getByRole('button',{name:'Employer profile settings'}))
  expect(router.push).toHaveBeenCalledWith('/settings?tab=hr')
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Preview Jobs'}))
  const preview=await screen.findByRole('dialog')
  expect(within(preview).getByRole('link',{name:'Settings → Human resources'})).toHaveAttribute('href','/settings?tab=hr')
})

it('shows draft actions only in the row menu and publishes the selected revision',async()=>{
  const draft={...job,state:'Draft' as const,active:true,filled:0}
  const save=jest.fn(),edit=jest.fn()
  render(<Jobs jobs={[draft]} data={{...data,role:'owner'}} site="demo" board={false} save={save} edit={edit}/>)
  expect(screen.queryByText('Edit job')).toBeNull()
  expect(screen.queryByText('Publish')).toBeNull()
  const open=()=>fireEvent.keyDown(screen.getByRole('button',{name:`Job actions: ${draft.title}`}),{key:'Enter'})
  open()
  fireEvent.click(await screen.findByRole('menuitem',{name:'Edit job'}))
  expect(edit).toHaveBeenCalledWith(draft.id)
  open()
  fireEvent.click(await screen.findByRole('menuitem',{name:'Publish'}))
  expect(save).toHaveBeenCalledWith({action:'publish',id:draft.id,revision:draft.revision,state:'Open'})
})

it('keeps the job status beside tabs and links the demo job to its public detail in a new tab',()=>{
  render(<LayoutProvider><RecruitmentWorkspace source={{demo}} opening={job.id}/></LayoutProvider>)
  const header=screen.getByRole('tablist',{name:'Job views'}).closest('[data-toolbar-font]')!
  expect(header).toContainElement(screen.getByRole('group',{name:'Job status'}))
  expect(status().getByRole('button',{name:'Open'})).toHaveAttribute('aria-current','step')
  expect(status().getByRole('button',{name:'Paused'})).toBeDisabled()
  expect(screen.queryByRole('link',{name:'Jobs'})).toBeNull()
  expect(screen.queryByRole('group',{name:'Job list tools'})).toBeNull()
  expect(screen.getByRole('heading',{name:job.title}).closest('header')).toContainElement(screen.getByRole('group',{name:'Job actions'}))
  const preview=screen.getByRole('link',{name:'Preview job'})
  expect(preview).toHaveAttribute('href',`/jobs/${data.portal!.slug}/${job.slug}`)
  expect(preview).toHaveAttribute('target','_blank')
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('does not create a public link for an unpublished job',async()=>{
  const draft=data.jobs.find(item=>item.state==='Draft')!
  render(<LayoutProvider><RecruitmentWorkspace source={{demo}} opening={draft.id}/></LayoutProvider>)
  expect(screen.queryByRole('link',{name:'Preview job'})).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Preview description'}))
  const dialog=await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent(draft.description)
  expect(dialog).not.toHaveTextContent(data.jobs[1].description)
  expect(within(dialog).queryByRole('link')).toBeNull()
})

it('keeps all list tools out of the job content and removes them for summary tabs',()=>{
  render(<LayoutProvider><RecruitmentWorkspace source={{demo}} opening={job.id}/></LayoutProvider>)
  const header=screen.getByRole('tablist',{name:'Job views'}).closest('[data-toolbar-font]')!
  for (const name of ['Applications','Candidates','Interviews','Offers','Analytics','Overview']) {
    fireEvent.mouseDown(screen.getByRole('tab',{name}),{button:0})
    expect(screen.getByRole('tabpanel',{name}).querySelector('[data-list-toolbar]')).toBeNull()
    const group=screen.queryByRole('group',{name:'Job list tools'})
    if (name==='Overview'||name==='Analytics') expect(group).toBeNull()
    else {
      expect(header).toContainElement(group)
      expect(within(group!).getByRole('button',{name:'Filters'})).toBeVisible()
      expect(within(group!).getByRole('button',{name:`Search ${name.toLowerCase()}...`})).toBeVisible()
    }
  }
})

function live(state:Opening['state'],overrides:Partial<Opening>={},role:'owner'|'recruiter'='owner') {
  const save=jest.fn(),edit=jest.fn()
  render(<LayoutProvider><JobDetail job={{...job,state,...overrides}} data={{...data,role}} section="Overview" sections={['Overview']}
    demo={false} busy={false} navigate={jest.fn()} save={save} edit={edit} preview={jest.fn()}>{null}</JobDetail></LayoutProvider>)
  return {save,edit}
}

it('edits a job field inline with the current revision and preserves the other terms',async()=>{
  const {save}=live('Draft',{department:'Operations',filled:1,capacity:3})
  fireEvent.click(screen.getByText('Operations'))
  const input=screen.getByRole('textbox',{name:'Department'})
  fireEvent.change(input,{target:{value:'  '}})
  expect(screen.getByRole('button',{name:'Save department'})).toBeDisabled()
  fireEvent.change(input,{target:{value:' Sales '}})
  fireEvent.keyDown(input,{key:'Enter'})
  await screen.findByText('Operations')
  expect(save).toHaveBeenCalledWith({action:'edit',id:job.id,revision:job.revision,slug:job.slug,title:job.title,
    department:'Sales',branch:job.branch,location:job.location,description:job.description,capacity:3})
  fireEvent.click(screen.getByText('1 / 3'))
  const positions=screen.getByRole('spinbutton',{name:'Positions'})
  fireEvent.change(positions,{target:{value:'1'}})
  expect(screen.getByRole('button',{name:'Save filled'})).toBeDisabled()
  fireEvent.keyDown(positions,{key:'Escape'})
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([['Draft','recruiter'],['Open','owner'],['Paused','owner'],['Filled','owner']] as const)(
  'protects %s fields for %s',(state,role)=>{
    live(state,{department:'Operations'},role)
    fireEvent.click(screen.getByText('Operations'))
    expect(screen.queryByRole('textbox')).toBeNull()
  })

it.each([
  ['Draft',['Open']],['Open',['Paused','Closed']],['Paused',['Open','Closed']],['Closed',['Open']],['Internal',[]],['Filled',[]],
] as const)('allows only authorized publication changes from %s', (state,allowed)=>{
  const {save}=live(state)
  const controls=status().getAllByRole('button')
  expect(status().getByRole('button',{name:state,current:'step'})).toBeVisible()
  controls.forEach(control=>fireEvent.click(control))
  expect(save.mock.calls.map(([change])=>change)).toEqual(allowed.map(next=>({action:'publish',state:next,id:job.id,revision:job.revision})))
})

it('keeps a recruiter read-only for publication even when the job is open',()=>{
  const {save}=live('Open',{},'recruiter')
  fireEvent.click(status().getByRole('button',{name:'Closed'}))
  expect(save).not.toHaveBeenCalled()
})

it('uses the actual public job link and exposes job-specific menu actions',async()=>{
  const {save}=live('Open')
  expect(screen.getByRole('link',{name:'View public job'})).toHaveAttribute('href',`/jobs/${data.portal!.slug}/${job.slug}`)
  fireEvent.keyDown(screen.getByRole('button',{name:'Open menu'}),{key:'Enter'})
  fireEvent.click(await screen.findByRole('menuitem',{name:'Pause intake'}))
  expect(save).toHaveBeenCalledWith({action:'publish',state:'Paused',id:job.id,revision:job.revision})
})

it.each([{active:false},{filled:job.capacity}])('prevents reopening an inactive or full job',changes=>{
  live('Closed',changes)
  expect(status().getByRole('button',{name:'Open'})).toBeDisabled()
})