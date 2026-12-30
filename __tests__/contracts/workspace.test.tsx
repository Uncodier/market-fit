import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ContractsPage from '@/app/contracts/page'
import { ContractsCollection } from '@/app/contracts/collection'
import { TopBarPrimaryActionsSlot } from '@/app/components/navigation/topbar-primary-actions'
import { ContractDetailView } from '@/app/contracts/detail'
import { ContractEditor } from '@/app/contracts/editor'
import { demoContracts } from '@/app/contracts/demo'
import { samples } from '@/app/contracts/templates/demo'
import { contractSettings, listContracts, saveContract } from '@/app/contracts/actions'
import { manage, prepareAgreement, recipientDirectory } from '@/app/contracts/signing/manage'
import { defaultPlan, type Envelope } from '@/app/contracts/signing/schema'
import { DETAIL_VIEW_LEAVE_EVENT, getDetailViewNeighbors } from '@/lib/navigation/detail-view-navigation'

let site = 'demo-ecom-es-456'
let demoId: string | null = site
const router = { push:jest.fn(),replace:jest.fn(),prefetch:jest.fn() }
jest.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/contracts', useSearchParams: () => new URLSearchParams(location.search) }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite:{ id:site } }) }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useScreenAccess: () => ({ isReady:true, canAccessNavKey:()=>true }) }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ isLayoutCollapsed:false }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t:(key:string)=>key,locale:'en' }) }))
jest.mock('@/lib/demo-utils', () => ({ ...jest.requireActual('@/lib/demo-utils'),getDemoSiteId:()=>demoId }))
jest.mock('@/app/contracts/actions', () => ({ listContracts:jest.fn(),saveContract:jest.fn(),contractSettings:jest.fn() }))
jest.mock('@/app/contracts/author/panel', () => ({ AuthorPanel:()=>null }))
jest.mock('@/app/contracts/signing/manage',()=>({manage:jest.fn(),prepareAgreement:jest.fn(),recipientDirectory:jest.fn()}))

beforeEach(() => {
  jest.clearAllMocks()
  window.history.replaceState(null,'','/contracts')
  site='demo-ecom-es-456'; demoId=site
  render(<header aria-label="Workspace"><TopBarPrimaryActionsSlot/></header>)
})

test('New contract appears only in the top bar and disappears in demo mode', async () => {
  demoId=null
  jest.mocked(listContracts).mockResolvedValueOnce({data:{rows:[],count:0}})
  const view=render(<ContractsCollection source={{site:'workspace',actor:'actor',demo:false}}/>)
  const topbar=screen.getByRole('banner',{name:'Workspace'})
  const create=screen.getByRole('link',{name:'New contract'})
  expect(topbar).toContainElement(create)
  expect(create).toHaveAttribute('href','/contracts/new')
  expect(topbar).not.toContainElement(screen.getByRole('link',{name:'Templates'}))
  expect(await screen.findByText('No contracts yet')).toBeInTheDocument()
  expect(topbar.querySelector('[data-topbar-list-state]')).toHaveAttribute('data-topbar-list-state','empty')
  demoId=site
  view.rerender(<ContractsPage/>)
  expect(screen.queryByRole('link',{name:'New contract'})).toBeNull()
})

test('sample collection, board and suggested question do not call live actions; a site mismatch clears data', async () => {
  const view=render(<ContractsPage/>)
  expect(await screen.findByRole('table')).toBeInTheDocument()
  expect(screen.queryByText('New contract')).toBeNull()
  expect(screen.queryByText(/Sample contracts/i)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Preview Ask'}))
  expect(screen.getByText(/Preview only, not sent/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Table view'}))
  fireEvent.click(screen.getByRole('button',{name:'Kanban view'}))
  view.rerender(<ContractsPage/>)
  expect(screen.getByRole('region',{name:'Partially signed'})).toBeInTheDocument()
  expect(location.search).toContain('view=board')
  site='demo-saas-en-123'
  view.rerender(<ContractsPage/>)
  expect(screen.queryByText('Partially signed')).toBeNull()
  expect(screen.getByRole('alert')).toBeInTheDocument()
  expect(listContracts).not.toHaveBeenCalled()
  expect(saveContract).not.toHaveBeenCalled()
})

test('shared search filters rows and detail navigation follows the visible order', async()=>{
  const view=render(<ContractsPage/>)
  const table=await screen.findByRole('table')
  const links=table.querySelectorAll('a')
  fireEvent.click(links[0].closest('tr')!)
  const href=new URL(router.push.mock.calls[0][0],location.origin)
  const key=href.searchParams.get('detailView')!
  expect(getDetailViewNeighbors(site,href.pathname,key)?.next).toBe(`${links[1].getAttribute('href')}?detailView=${key}`)
  fireEvent.click(screen.getByRole('button',{name:'Search contracts'}))
  fireEvent.change(screen.getByRole('textbox',{name:'Search contracts'}),{target:{value:'confidentiality'}})
  view.rerender(<ContractsPage/>)
  expect(await screen.findByText('Mutual confidentiality agreement')).toBeInTheDocument()
  expect(screen.getAllByRole('row')).toHaveLength(2)
  expect(listContracts).not.toHaveBeenCalled()
})

test('detail keeps the lead-style About sidebar and read-only progress when switching tabs', async()=>{
  const [row]=await demoContracts(site)
  render(<ContractDetailView source={{site,demo:true}} row={row} refresh={jest.fn()}/>)
  expect(screen.getByRole('heading',{name:row.title})).toBeInTheDocument()
  expect(screen.queryByRole('tab',{name:'Activity'})).toBeNull()
  expect(screen.getByRole('heading',{name:'Activity'})).toBeInTheDocument()
  expect(screen.getByRole('complementary',{name:'About this contract'})).toHaveTextContent(row.id)
  expect(screen.getByRole('group',{name:'Signing progress'}).querySelector('button[aria-current="step"]')).toBeDisabled()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Document'}),{button:0})
  expect(screen.getByText(row.body)).toBeInTheDocument()
  expect(screen.getByText('Pending')).toBeInTheDocument()
  expect(screen.getByText('Signatures · Sample')).toBeInTheDocument()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Linked records'}),{button:0})
  expect(screen.getByRole('link',{name:'View subscription'})).toHaveAttribute('href',`/subscriptions/${row.subscription_id}`)
  expect(screen.getByRole('tab',{name:'Document'})).toHaveAttribute('aria-selected','true')
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Recipients'}),{button:0})
  expect(screen.getByRole('link',{name:`Contract lead · ${row.customer}`})).toHaveAttribute('href',`/leads/${row.lead_id}`)
  expect(screen.getByRole('table',{name:'Contract recipients'})).toHaveTextContent('EMP-002')
  expect(screen.getByRole('link',{name:'Employee · Diego Ríos'})).toHaveAttribute('href',`/employee/${row.sampleEmployee!.id}`)
  expect(screen.getByText('Manager · Lucía Vega')).toBeInTheDocument()
  expect(recipientDirectory).not.toHaveBeenCalled()
  expect(manage).not.toHaveBeenCalled()
  expect(saveContract).not.toHaveBeenCalled()
})

test('activity includes signing and revisions; signed PDF and recipient details use the current envelope', async()=>{
  const [sample]=await demoContracts(site)
  const source={site:'workspace',actor:'actor',demo:false as const}
  const row={...sample,status:'review' as const,progress:{state:'signed',signed:1,required:1,activation:'none',expires:sample.updated_at,final:true}}
  const party={position:1,name:row.customer,role:'signer' as const,email:'client@example.org',accepted:row.updated_at,eligible:false,delivery:'Accepted by mail provider'}
  const envelope:Envelope={id:'envelope',state:'signed',digest:'hash',revision:row.revision,expires:row.updated_at,completed:row.updated_at,
    final:true,original:false,activation:'none',plan:defaultPlan,events:[{at:row.updated_at,event:'signed',party:1,note:null}],
    parties:[party,{...party,position:2,name:row.recipients[1],email:'cc@example.org',role:'copy',accepted:null}]}
  jest.mocked(manage).mockResolvedValue({data:{envelope}})
  jest.mocked(recipientDirectory).mockResolvedValue({data:{envelope,employees:[],leads:[{...row.sampleLead!,email:party.email}],
    suppliers:[{id:'provider',name:'Studio',status:'approved',email:'CLIENT@example.org',contact:'Taylor',role:'Director',primary:true,phone:'123',company:{id:'org',name:'Co'}}]}})
  render(<ContractDetailView source={source} row={row} refresh={jest.fn()}/>)
  expect(await screen.findByText('signed')).toBeInTheDocument()
  expect(screen.getByRole('button',{name:'Duplicate'})).toBeInTheDocument()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Document'}),{button:0})
  expect(screen.getByTitle('Signed PDF and certificate')).toHaveAttribute('src',expect.stringContaining(`revision=${row.revision}&op=final`))
  expect(await screen.findByText(/1\. .* · Signed/)).toBeInTheDocument()
  expect(screen.queryByText(row.body)).toBeNull()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Recipients'}),{button:0})
  expect(await screen.findByRole('link',{name:'Supplier · Studio'})).toHaveAttribute('href','/suppliers/provider')
  expect(screen.getByRole('link',{name:'Company · Co'})).toHaveAttribute('href','/companies/org')
  expect(screen.getByText('No signature required')).toBeInTheDocument()
  expect(screen.queryByText(/Employee ·/)).toBeNull()
  expect(screen.getByText(/Taylor · Director · Primary contact · 123/)).toBeInTheDocument()
  expect(recipientDirectory).toHaveBeenCalledWith(source,{id:row.id,revision:row.revision})
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Signing'}),{button:0})
  expect(await screen.findByRole('table',{name:'Contract recipients'})).toHaveTextContent(party.email)
  expect(screen.queryByText('Linked profiles')).toBeNull()
  expect(screen.queryByText('Send fresh link')).toBeNull()
})

test('a partially signed document opens an internal preview, not an unsigned or certified copy',async()=>{
  const [sample]=await demoContracts(site)
  const row={...sample,status:'review' as const,progress:{state:'waiting',signed:1,required:2,activation:'none',expires:sample.updated_at,final:false}}
  jest.mocked(manage).mockResolvedValue({data:{envelope:null}})
  render(<ContractDetailView source={{site:'workspace',actor:'actor',demo:false}} row={row} refresh={jest.fn()}/>)
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Document'}),{button:0})
  expect(await screen.findByTitle('Signature preview')).toHaveAttribute('src',expect.stringContaining(`revision=${row.revision}&op=partial`))
  expect(screen.getByText(/Not a final copy/)).toBeInTheDocument()
  expect(screen.queryByTitle('Signed PDF and certificate')).toBeNull()
})

const live={site:'workspace',actor:'actor',demo:false as const}
const draftSample=async()=> (await demoContracts(site)).find(r=>r.status==='draft')!
const sendButton=()=>screen.getByRole('button',{name:'Send contract'})

test('an assistant review handoff opens the matching draft without saving or sending',async()=>{
  const row={...await draftSample(),recipients:[]}
  const view=render(<ContractDetailView row={row} source={live} refresh={jest.fn()} reviewRevision={row.revision+1}/>)
  expect(screen.queryByRole('textbox',{name:'Document'})).not.toBeInTheDocument()
  expect(screen.getByRole('tab',{name:'Overview'})).toHaveAttribute('aria-selected','true')
  view.rerender(<ContractDetailView key="current" row={row} source={live} refresh={jest.fn()} reviewRevision={row.revision}/>)
  expect(screen.getByText('Add at least one recipient.')).toBeInTheDocument()
  expect(sendButton()).toBeDisabled()
  expect(saveContract).not.toHaveBeenCalled()
  expect(prepareAgreement).not.toHaveBeenCalled()
})

test('Send contract advances a complete draft to its saved review without sending',async()=>{
  const row={...await draftSample(),body:'Final text'}
  const openReview=jest.fn()
  jest.mocked(saveContract).mockResolvedValueOnce({data:{id:row.id,revision:2}})
  jest.mocked(contractSettings).mockResolvedValueOnce({data:{expiration:14,ordered:true,collection:false}})
  const view=render(<ContractDetailView row={row} source={live} refresh={jest.fn()} openReview={openReview}/>)
  expect(screen.getByRole('banner',{name:'Workspace'})).toContainElement(sendButton())
  expect(screen.getByRole('heading',{name:row.title}).closest('header')).toContainElement(screen.getByRole('button',{name:'Edit draft'}))
  fireEvent.click(sendButton())
  await waitFor(()=>expect(openReview).toHaveBeenCalledWith(2))
  expect(saveContract).toHaveBeenCalledWith(live,expect.objectContaining({status:'review',id:row.id,revision:1,body:row.body,recipients:row.recipients,paper_size:row.paper_size}))
  expect(jest.mocked(saveContract).mock.calls[0][1]).not.toHaveProperty('terms')
  view.rerender(<ContractDetailView key="review" row={{...row,status:'review',revision:2}} source={live} refresh={jest.fn()} reviewRevision={2}/>)
  expect(screen.getByRole('tab',{name:'Review & send'})).toHaveAttribute('aria-selected','true')
  expect(screen.queryByRole('button',{name:'Send contract'})).toBeNull()
  expect(await screen.findByRole('button',{name:'Confirm and send'})).toBeDisabled()
  expect(prepareAgreement).not.toHaveBeenCalled()
})

test('incomplete drafts show actionable requirements and use corrected text for review',async()=>{
  const row={...await draftSample(),recipients:[]}
  const openReview=jest.fn()
  jest.mocked(saveContract).mockResolvedValueOnce({data:{id:row.id,revision:2}})
  render(<ContractDetailView row={row} source={live} refresh={jest.fn()} openReview={openReview}/>)
  fireEvent.click(sendButton())
  expect(screen.getByText('Resolve all template variables.')).toBeInTheDocument()
  expect(screen.getByText('Add at least one recipient.')).toBeInTheDocument()
  expect(sendButton()).toBeDisabled()
  expect(saveContract).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Document'),{target:{value:'Ready to review'}})
  fireEvent.change(screen.getByLabelText(/Recipients · one name/),{target:{value:'Taylor'}})
  fireEvent.click(sendButton())
  await waitFor(()=>expect(openReview).toHaveBeenCalledWith(2))
  expect(saveContract).toHaveBeenCalledWith(live,expect.objectContaining({status:'review',body:'Ready to review',recipients:['Taylor']}))
  expect(prepareAgreement).not.toHaveBeenCalled()
})

test('the shortcut opens existing reviews without resaving, and is absent after dispatch',async()=>{
  const row={...await draftSample(),body:'Ready',status:'review' as const}
  jest.mocked(contractSettings).mockResolvedValueOnce({data:{expiration:14,ordered:true,collection:false}})
  const view=render(<ContractDetailView row={row} source={live} refresh={jest.fn()}/>)
  fireEvent.click(sendButton())
  expect(await screen.findByRole('button',{name:'Confirm and send'})).toBeDisabled()
  expect(saveContract).not.toHaveBeenCalled()
  expect(prepareAgreement).not.toHaveBeenCalled()
  view.rerender(<ContractDetailView key="sent" row={{...row,progress:{state:'sent',signed:0,required:2,activation:'none',expires:'',final:false}}} source={live} refresh={jest.fn()}/>)
  expect(screen.queryByRole('button',{name:'Send contract'})).toBeNull()
})

test('a stale draft stays on the record and never prepares invitations',async()=>{
  const row={...await draftSample(),body:'Ready'}
  const openReview=jest.fn()
  jest.mocked(saveContract).mockResolvedValueOnce({error:'Revision changed.'})
  render(<ContractDetailView row={row} source={live} refresh={jest.fn()} openReview={openReview}/>)
  fireEvent.click(sendButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Revision changed.')
  expect(sendButton()).toBeEnabled()
  expect(openReview).not.toHaveBeenCalled()
  expect(prepareAgreement).not.toHaveBeenCalled()
})

test('demo draft previews sending but never performs live reads or writes',async()=>{
  render(<ContractDetailView row={await draftSample()} source={{site,demo:true}} refresh={jest.fn()}/>)
  fireEvent.click(sendButton())
  expect(screen.getByText(/No invitations can be sent/)).toBeInTheDocument()
  expect(screen.getByRole('button',{name:'Download exact preview'})).toBeDisabled()
  expect(screen.getByRole('button',{name:'Confirm and send'})).toBeDisabled()
  for (const action of [saveContract,contractSettings,prepareAgreement,manage]) expect(action).not.toHaveBeenCalled()
})

test('record navigation asks before discarding a changed draft', async () => {
  const row=(await demoContracts(site)).find(r=>r.status==='draft')!
  const confirm=jest.spyOn(window,'confirm').mockReturnValue(false)
  try {
    render(<ContractEditor source={{site:'site',actor:'actor'}} row={row} refresh={jest.fn()}/>)
    expect(window.dispatchEvent(new Event(DETAIL_VIEW_LEAVE_EVENT,{cancelable:true}))).toBe(true)
    fireEvent.change(screen.getByDisplayValue(row.title),{target:{value:'Amended proposal'}})
    expect(window.dispatchEvent(new Event(DETAIL_VIEW_LEAVE_EVENT,{cancelable:true}))).toBe(false)
    expect(confirm).toHaveBeenCalledTimes(1)
  } finally {confirm.mockRestore()}
})

test('a sample NDA can be previewed but has no financial or signing action', async () => {
  const row=(await demoContracts(site)).find(r=>r.id.endsWith('-nda'))!
  render(<ContractDetailView source={{site,demo:true}} row={row} refresh={jest.fn()}/>)
  expect(screen.queryByRole('tab',{name:'Billing'})).toBeNull()
  const preview=screen.getByRole('link',{name:'Recipient preview'})
  expect(preview).toHaveAttribute('href',`/sign?preview=${row.id}&revision=${row.revision}`)
  expect(preview).toHaveAttribute('target','_blank')
  expect(preview).toHaveAttribute('rel','noopener noreferrer')
  for (const button of screen.queryAllByRole('button',{name:/sign|send|pay/i})) expect(button).toBeDisabled()
  expect(saveContract).not.toHaveBeenCalled()
})

test('starting from a library template preserves text, standard paper and positions but not recipient identities',async()=>{
  const template=samples(site)[0]
  jest.mocked(saveContract).mockResolvedValue({error:'Source changed.'})
  render(<ContractEditor source={{site:'site',actor:'actor'}} template={template} origin={{lead:'customer',name:'Acme',plan:'plan'}}/>)
  expect(screen.getByDisplayValue(template.title)).toBeInTheDocument()
  expect(screen.getByLabelText(/Recipients · one name/)).toHaveValue('')
  expect(saveContract).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Save draft'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Source changed.')
  const text=[template.body,...template.clauses!.map(c=>c.body)].join('\n\n')
  expect(jest.mocked(saveContract).mock.calls[0][1]).toMatchObject({body:text,paper_size:template.paper_size,
    recipients:[],status:'draft',signing_layout:template.signing_layout})
})

test('quotation template saves only after explicit review, without a client amount or status override', async () => {
  const scope={site:'site',actor:'actor'}
  jest.mocked(saveContract).mockResolvedValue({error:'Source changed.'})
  render(<ContractEditor source={scope} quote={{id:'quote',lead_id:'customer',customer:'Acme',deal_id:null,amount:50,currency:'USD'}}/>)
  expect(saveContract).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Page size'),{target:{value:'Letter'}})
  fireEvent.click(screen.getByRole('button',{name:'Save draft'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('Source changed.')
  const draft=jest.mocked(saveContract).mock.calls[0][1]
  expect(draft).toMatchObject({status:'draft',lead_id:'customer',quotation_id:'quote',revision:0,paper_size:'Letter'})
  expect(draft).not.toHaveProperty('amount')
  expect(router.replace).not.toHaveBeenCalled()
})