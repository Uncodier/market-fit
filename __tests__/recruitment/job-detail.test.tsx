import '@testing-library/jest-dom'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { LayoutProvider } from '@/app/context/LayoutContext'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { recruitmentDemo } from '@/app/hr/recruitment/demo'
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