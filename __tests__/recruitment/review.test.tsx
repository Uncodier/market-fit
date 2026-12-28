import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { recruitmentDemo } from '@/app/hr/recruitment/demo'
import { Review } from '@/app/hr/recruitment/review'
import { readBranches } from '@/app/hr/people-actions'
import type { Workspace } from '@/app/hr/recruitment/model'

jest.mock('@/app/hr/recruitment/actions',()=>({recruitmentMembers:async()=>[]}))
jest.mock('@/app/hr/people-actions',()=>({readBranches:jest.fn(),readOrgDirectory:jest.fn()}))
jest.mock('@/app/employee/actions',()=>({readEmployeePayroll:jest.fn()}))
jest.mock('@/app/context/LocalizationContext',()=>({useLocalization:()=>({t:(key:string)=>key,locale:'en'})}))

const demo=getWorkforceDemo('demo-ecom-es-456')!
const base=recruitmentDemo(demo,{section:'Overview',search:'',page:1})
const scope={site:demo.employees[0].id,actor:demo.employees[1].id}
function open(name:string,role:Workspace['role']='owner') {
  const data={...base,role}
  const row=data.rows.find(r=>r.name===name)!
  const save=jest.fn().mockResolvedValue(undefined)
  render(<SWRConfig value={{provider:()=>new Map()}}>
    <Review row={row} data={data} scope={scope} save={save} refresh={jest.fn()} add={jest.fn()}/>
  </SWRConfig>)
  return {row,save}
}

it('requires HR to re-enter the email before confirming a new employee',async()=>{
  jest.mocked(readBranches).mockResolvedValue(demo.branches)
  const {row,save}=open('Alex Lake')
  fireEvent.change(screen.getByLabelText('Employee match'),{target:{value:'new'}})
  const email=screen.getByLabelText(/Re-enter the email/)
  expect(email).toHaveValue('')
  const button=screen.getByRole('button',{name:'Confirm hire'})
  await waitFor(()=>expect(button).not.toBeDisabled())
  fireEvent.click(screen.getByLabelText(/I verified the identity/))
  fireEvent.change(email,{target:{value:'other@example.test'}})
  fireEvent.click(button)
  expect(screen.getByRole('alert')).toHaveTextContent('Email does not match')
  expect(save).not.toHaveBeenCalled()
  fireEvent.change(email,{target:{value:row.email}})
  fireEvent.click(button)
  expect(save).toHaveBeenCalledWith(expect.objectContaining({action:'hire',mode:'new',verifiedEmail:row.email,offer:row.offer!.id}))
})

it('provides a reasoned closure instead of leaving accepted offers pending',async()=>{
  jest.mocked(readBranches).mockResolvedValue(demo.branches)
  const {row,save}=open('Alex Lake')
  await screen.findByText(new RegExp(`Proposed: .*${demo.branches[0].name}`))
  fireEvent.click(screen.getByText('Close application and cancel offer'))
  fireEvent.change(screen.getByLabelText('Outcome'),{target:{value:'Rejected'}})
  fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Position filled'}})
  fireEvent.click(screen.getByRole('button',{name:'Confirm closure'}))
  expect(save).toHaveBeenCalledWith({action:'resolve',id:row.id,offer:row.offer!.id,version:row.version,outcome:'Rejected',reason:'Position filled'})
})

it('allows an approver to approve exactly one draft, not hire or send',()=>{
  const {row,save}=open('Casey Rivera','approver')
  fireEvent.click(screen.getByText('Approve terms'))
  expect(save).toHaveBeenCalledWith({action:'approve',id:row.id,offer:row.offer!.id,version:row.version})
  expect(screen.queryByText('Confirm hire')).toBeNull()
  expect(screen.queryByText('Mark as sent externally')).toBeNull()
  expect(screen.queryByText('Review resume and activity')).toBeNull()
})