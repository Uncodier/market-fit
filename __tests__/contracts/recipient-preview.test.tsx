import { fireEvent, render, screen } from '@testing-library/react'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { readContract } from '@/app/contracts/actions'
import { demoContracts } from '@/app/contracts/demo'
import { loadPreview } from '@/app/sign/preview-data'
import SignPage from '@/app/sign/page'
import { inspect, requestCode, respond, verifyCode } from '@/app/sign/actions'
import { consent, download, initialParties } from '@/app/contracts/signing/schema'

jest.mock('server-only',()=>({}),{virtual:true})
jest.mock('next/headers',()=>({cookies:jest.fn()}))
jest.mock('next/navigation',()=>({useRouter:()=>({push:jest.fn()})}))
jest.mock('@/lib/supabase/server',()=>({createClient:jest.fn()}))
jest.mock('@/app/contracts/actions',()=>({readContract:jest.fn()}))
jest.mock('@/app/contracts/signing/manage',()=>({manage:jest.fn()}))
jest.mock('@/app/contracts/signing/schema',()=>({...jest.requireActual('@/app/contracts/signing/schema'),download:jest.fn()}))
jest.mock('@/app/sign/actions',()=>({inspect:jest.fn(),requestCode:jest.fn(),verifyCode:jest.fn(),respond:jest.fn(),signedCopy:jest.fn()}))

const demo='demo-ecom-es-456'
const site='11111111-1111-4111-8111-111111111111'
const actor='22222222-2222-4222-8222-222222222222'
const id='33333333-3333-4333-8333-333333333333'
function setCookies(values:Record<string,string>) {
  jest.mocked(cookies).mockResolvedValue({get:(key:string)=>values[key]?{value:values[key]}:undefined} as unknown as Awaited<ReturnType<typeof cookies>>)
}
const page=(query:Record<string,string|string[]>)=>SignPage({searchParams:Promise.resolve(query)})

beforeEach(()=>{
  jest.clearAllMocks()
  setCookies({market_fit_demo_site_id:demo})
  window.history.replaceState(null,'','/sign')
})

test('preview uses the recipient layout with per-person fields but no invitation or payment session',async()=>{
  const [sample]=await demoContracts(demo)
  render(await page({preview:sample.id,revision:String(sample.revision)}))
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent(sample.title)
  expect(screen.getByText(sample.body)).toBeInTheDocument()
  expect(screen.getByRole('combobox')).toHaveValue('1')
  expect(screen.getByLabelText('signature 1')).toBeDisabled()
  fireEvent.click(screen.getByText('Other actions'))
  for (const name of ['Sign agreement','Request changes','Decline']) expect(screen.getByRole('button',{name})).toBeDisabled()
  expect(screen.queryByText('View invoice and pay')).toBeNull()
  expect(screen.queryByText('Email verification code')).toBeNull()
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'0'}})
  expect(screen.getByText('There are no more actions required from you.')).toBeInTheDocument()
  expect(screen.getByRole('link',{name:'Back to contract'})).toHaveAttribute('href',`/contracts/${sample.id}`)
  for (const fn of [createClient,readContract,requestCode,verifyCode,inspect,respond]) expect(fn).not.toHaveBeenCalled()
})

test('direct Habituall preview is fixture-only and guides the selected signer without signing',async()=>{
  setCookies({})
  render(await page({preview:'demo-habituall-draft',revision:'1'}))
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('New services proposal')
  expect(screen.getByRole('article',{name:'Page 1'})).toHaveTextContent('Workspace access')
  expect(screen.getByRole('link',{name:'Back to contract'})).toHaveAttribute('href','/demo?client=demo-habituall&page=/contracts/demo-habituall-draft')
  expect(screen.queryByText('Actual size')).toBeNull()
  expect(screen.getByRole('button',{name:'Enter fullscreen'})).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Zoom in'}))
  expect(screen.getByRole('button',{name:'Reset zoom'})).toHaveTextContent('125%')
  fireEvent.click(screen.getByRole('button',{name:'Reset zoom'}))
  expect(screen.getByRole('button',{name:'Reset zoom'})).toHaveTextContent('100%')
  fireEvent.click(screen.getByRole('button',{name:'Start'}))
  expect(document.activeElement).toHaveTextContent('Page 1')
  expect(screen.getByRole('button',{name:'Preview Signature 1'})).toHaveFocus()
  expect(screen.getByText('1 of 3 viewed')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Next'}))
  expect(screen.getByRole('button',{name:'Preview Initials 2'})).toHaveFocus()
  fireEvent.click(screen.getByRole('button',{name:'Go to Date signed 3'}))
  expect(screen.getByRole('button',{name:'Preview Date signed 3'})).toHaveFocus()
  expect(screen.getByText('3 of 3 viewed')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Review'}))
  expect(document.activeElement).toHaveTextContent('Review & sign')
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'1'}})
  expect(screen.getByText('0 of 1 viewed')).toBeInTheDocument()
  expect(screen.queryByRole('button',{name:'Preview Initials 2'})).toBeNull()
  expect(screen.getByRole('complementary',{name:'Signing panel'})).toHaveTextContent('Leo Mora')
  expect(screen.getByRole('button',{name:'Sign agreement'})).toBeDisabled()
  for (const fn of [createClient,readContract,requestCode,verifyCode,inspect,respond]) expect(fn).not.toHaveBeenCalled()
})

test('preview fails closed for invalid parameters, a different demo, missing workspace and anonymous access',async()=>{
  for (const preview of [id,'demo-habituall-nda',[id,id]]) expect(await loadPreview(preview,'1')).toBeNull()
  setCookies({})
  expect(await loadPreview(id,'1')).toBeNull()
  setCookies({mf_current_site_id:site})
  expect(await loadPreview(id,'0')).toBeNull()
  expect(createClient).not.toHaveBeenCalled()
  jest.mocked(createClient).mockResolvedValue({auth:{getUser:async()=>({data:{user:{id:actor,is_anonymous:true}}})}})
  render(await page({preview:id,revision:'1'}))
  expect(screen.getByText('Preview unavailable')).toBeInTheDocument()
  expect(readContract).not.toHaveBeenCalled()
  expect(screen.queryByText('Email verification code')).toBeNull()
})

test('live preview binds the signed-in actor, site and saved unsent revision and omits internal records',async()=>{
  const [sample]=await demoContracts(demo)
  const row={...sample,id,status:'review' as const,signing_layout:[{role:'approver' as const,fields:[]},{role:'signer' as const,fields:[{type:'signature' as const,page:1,x:10,y:20,width:55,height:8}]}]}
  setCookies({mf_current_site_id:site})
  jest.mocked(createClient).mockResolvedValue({auth:{getUser:async()=>({data:{user:{id:actor}}})}})
  jest.mocked(readContract).mockResolvedValueOnce({error:'Denied'}).mockResolvedValue({data:row})
  expect(await loadPreview(id,'2')).toBeNull()
  expect(await loadPreview(id,'1')).toBeNull()
  const data=await loadPreview(id,'2')
  expect(readContract).toHaveBeenCalledWith({site,actor},id)
  expect(data?.parties[0]).toEqual({name:row.recipients[0],role:'approver',fields:[]})
  expect(data?.signedCount).toBe(0)
  for (const key of ['invoices','sampleLead','sampleEmployee','versions','lead_id','subscription_id']) expect(data).not.toHaveProperty(key)
  jest.mocked(readContract).mockResolvedValueOnce({data:{...row,progress:{state:'sent',signed:0,required:1,activation:'none',expires:'',final:false}}})
  expect(await loadPreview(id,'2')).toBeNull()
})

test('guided signing requires a reviewed PDF, complete fields and consent before confirmation',async()=>{
  setCookies({})
  window.history.replaceState(null,'',`/sign#${'B'.repeat(32)}`)
  jest.mocked(requestCode).mockResolvedValueOnce(true)
  jest.mocked(verifyCode).mockResolvedValueOnce({data:'verified'})
  const [party]=initialParties(['Taylor'])
  jest.mocked(inspect).mockResolvedValueOnce({data:{...party,title:'Agreement',state:'sent',document:'review-document',digest:'digest',
    payer:false,accepted:false,final:false,consent,expires:'2027-03-01',invoices:[],fields:[party.fields[0],{...party.fields[0],type:'name',y:35}]}})
  render(await page({}))
  fireEvent.click(screen.getByRole('button',{name:'Email verification code'}))
  fireEvent.change(await screen.findByLabelText('Verification code'),{target:{value:'12345678'}})
  fireEvent.click(screen.getByRole('button',{name:'Verify and open'}))
  const sign=await screen.findByRole('button',{name:'Sign agreement'})
  const accept=screen.getByLabelText(consent)
  expect(accept).toBeDisabled()
  expect(sign).toBeDisabled()
  fireEvent.click(screen.getByRole('button',{name:'Download reviewed PDF'}))
  expect(download).toHaveBeenCalledWith('review-document','review')
  fireEvent.click(accept)
  fireEvent.change(screen.getByLabelText('signature 1'),{target:{value:'Taylor'}})
  expect(sign).toBeDisabled()
  expect(screen.getByText('1 of 2 complete')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Next required field'}))
  expect(screen.getByLabelText('name 2')).toHaveFocus()
  fireEvent.change(screen.getByLabelText('name 2'),{target:{value:'Taylor'}})
  expect(screen.getByText('2 of 2 complete')).toBeInTheDocument()
  expect(sign).toBeEnabled()
  const confirm=jest.spyOn(window,'confirm').mockReturnValue(false)
  try {
    fireEvent.click(sign)
    expect(confirm).toHaveBeenCalled()
    expect(respond).not.toHaveBeenCalled()
  } finally {confirm.mockRestore()}
})

test('normal invitation still starts with email verification, not a preview',async()=>{
  const invitation='A'.repeat(32)
  window.history.replaceState(null,'',`/sign#${invitation}`)
  jest.mocked(requestCode).mockResolvedValue(true)
  render(await page({}))
  expect(window.location.hash).toBe('')
  fireEvent.click(screen.getByRole('button',{name:'Email verification code'}))
  expect(await screen.findByLabelText('Verification code')).toBeInTheDocument()
  expect(requestCode).toHaveBeenCalledWith(invitation)
  expect(readContract).not.toHaveBeenCalled()
})