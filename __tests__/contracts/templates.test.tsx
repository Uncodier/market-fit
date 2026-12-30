import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import TemplatesPage from '@/app/contracts/templates/page'
import { TopBarPrimaryActionsSlot } from '@/app/components/navigation/topbar-primary-actions'
import { TemplateDetail } from '@/app/contracts/templates/detail'
import { samples } from '@/app/contracts/templates/demo'
import { fillVariables } from '@/app/contracts/templates/variables'
import { FillVariables } from '@/app/contracts/templates/fill'
import { loadValues } from '@/app/contracts/templates/values'
import { changeLibrary, listLibrary, libraryHistory, libraryVersion, clauseHeads, usingTemplates, readLibrary } from '@/app/contracts/author/library'
import { compose, pin } from '@/app/contracts/author/composition'
import { layoutSchema, partiesFor } from '@/app/contracts/signing/signature-layout'
import { getNavKeyForPath, isScreenBlocked } from '@/lib/auth/screen-access'
import { getHelpScreen } from '@/app/components/screen-assistant/screen-faqs'
import { LAUNCHER_APPS } from '@/app/config/launcher-groups'
import { getModuleImageUrl, getModuleImagePrompt, MODULE_IMAGE_HINTS } from '@/app/config/module-image-visuals'

const router={push:jest.fn(),replace:jest.fn(),prefetch:jest.fn()}
const site='demo-ecom-es-456'
let demoId:string|null=site
const scope={siteId:'10000000-0000-4000-8000-000000000001',actorId:'10000000-0000-4000-8000-000000000002'}
const source={site,demo:true as const}
const live={site:'workspace',actor:'actor',demo:false as const}
jest.mock('next/navigation',()=>({useRouter:()=>router,usePathname:()=>'/contracts/templates',useSearchParams:()=>new URLSearchParams(location.search)}))
jest.mock('@/app/context/SiteContext',()=>({useSite:()=>({currentSite:{id:demoId ?? scope.siteId},requestScope:scope})}))
jest.mock('@/app/context/ScreenAccessContext',()=>({useScreenAccess:()=>({isReady:true,verifiedWorkspaceLists:{...scope,isAdmin:true},canAccessNavKey:()=>true})}))
jest.mock('@/app/context/LayoutContext',()=>({useLayout:()=>({isLayoutCollapsed:false})}))
jest.mock('@/app/context/LocalizationContext',()=>({useLocalization:()=>({t:(key:string)=>key,locale:'en'})}))
jest.mock('@/lib/demo-utils',()=>({...jest.requireActual('@/lib/demo-utils'),getDemoSiteId:()=>demoId}))
jest.mock('@/app/contracts/author/library',()=>({listLibrary:jest.fn(),libraryHistory:jest.fn(),libraryVersion:jest.fn(),changeLibrary:jest.fn(),clauseHeads:jest.fn(),usingTemplates:jest.fn(),readLibrary:jest.fn()}))
jest.mock('@/app/contracts/author/ai',()=>({aiConfigured:jest.fn(),confirmSources:jest.fn(),propose:jest.fn()}))
jest.mock('@/app/contracts/signing/manage',()=>({manage:jest.fn()}))
jest.mock('@/app/contracts/templates/values',()=>({loadValues:jest.fn()}))

beforeEach(()=>{jest.clearAllMocks();demoId=site;window.history.replaceState(null,'','/contracts/templates')})
const tab=(name:string)=>fireEvent.mouseDown(screen.getByRole('tab',{name}),{button:0})

test('dedicated app owns its library, detail and help routes and inherits contract restrictions',()=>{
  const app=LAUNCHER_APPS.find(x=>x.item.key==='contractTemplates')!
  expect(app.area).toBe('sales')
  expect(MODULE_IMAGE_HINTS.contractTemplates.split(' ').length).toBeLessThanOrEqual(3)
  expect(getModuleImagePrompt(app.area,app.item.key,'')).toContain('fanned template stack')
  expect(getModuleImageUrl(app.area,app.item.key,'')).toMatch(/contractTemplates\.[0-9a-f]{12}\.webp$/)
  for(const path of ['/contracts/templates','/contracts/templates/new','/contracts/templates/one']) {
    expect(getNavKeyForPath(path,new URLSearchParams())).toBe('contractTemplates')
    expect(getHelpScreen(path,new URLSearchParams())?.key).toBe('contractTemplates')
  }
  expect(isScreenBlocked('collaborator',['salesContracts'],'contractTemplates')).toBe(true)
  expect(getNavKeyForPath('/contracts/one',new URLSearchParams())).toBe('salesContracts')
})

test('the top bar creates the active library kind and clears on leaving the library',()=>{
  demoId=null
  render(<header aria-label="Workspace"><TopBarPrimaryActionsSlot/></header>)
  const view=render(<TemplatesPage/>)
  const topbar=screen.getByRole('banner',{name:'Workspace'})
  const template=screen.getByRole('link',{name:'New template'})
  expect(topbar).toContainElement(template)
  expect(template).toHaveAttribute('href','/contracts/templates/new?kind=template')
  tab('Clauses')
  view.rerender(<TemplatesPage/>)
  expect(screen.queryByRole('link',{name:'New template'})).toBeNull()
  const clause=screen.getByRole('link',{name:'New clause'})
  expect(topbar).toContainElement(clause)
  expect(clause).toHaveAttribute('href','/contracts/templates/new?kind=clause')
  view.unmount()
  expect(topbar).not.toContainElement(clause)
})

test('demo library switches between templates and clauses without live reads',async()=>{
  render(<TopBarPrimaryActionsSlot/>)
  const view=render(<TemplatesPage/>)
  expect(await screen.findByRole('table',{name:'Contract templates'})).toHaveTextContent('Membership renewal agreement')
  expect(screen.queryByText('New template')).toBeNull()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Clauses'}),{button:0})
  view.rerender(<TemplatesPage/>)
  expect(await screen.findByRole('table',{name:'Contract clauses'})).toHaveTextContent('Written notice')
  expect(screen.queryByRole('link',{name:'New clause'})).toBeNull()
  expect(listLibrary).not.toHaveBeenCalled()
})

test.each(['demo-saas-en-123','demo-ecom-es-456','demo-habituall'])('read-only paper and earlier versions for %s',async site=>{
  const item=samples(site)[0]
  render(<TemplateDetail source={{...source,site}} kind="template" item={item}/>)
  expect(screen.getByRole('article',{name:'Page 1'})).toHaveTextContent('Scope')
  expect(screen.queryByText('All templates')).toBeNull()
  const status=screen.getByRole('group',{name:'Approval status'})
  expect(status.parentElement).toContainElement(screen.getByRole('tablist',{name:'Library item'}))
  expect(status.querySelector('button[aria-current="step"]')).toBeDisabled()
  expect(status.querySelector('button[aria-current="step"]')).toHaveTextContent('Approved')
  const actions=screen.getByRole('group',{name:'Library actions'})
  expect(actions.closest('header')).toContainElement(screen.getByRole('heading',{level:1,name:item.title}))
  expect(status.parentElement).not.toContainElement(actions)
  for (const name of ['Duplicate','Edit']) expect(within(actions).getByRole('button',{name})).toBeEnabled()
  expect(screen.getAllByRole('tab').map(t=>t.textContent)).toEqual(['Preview','Clauses','Recipients','Fields','History'])
  expect(screen.queryByText('Recipient 2')).toBeNull()
  tab('Recipients')
  expect(screen.getByRole('table',{name:'Recipient roles'})).toBeInTheDocument()
  expect(screen.getByText('Recipient 2')).toBeInTheDocument()
  tab('Fields')
  expect(screen.getAllByText(/signature · Page 1/)).toHaveLength(2)
  expect(screen.queryByText('Use template')).toBeNull()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'History'}),{button:0})
  expect(screen.queryByRole('combobox')).toBeNull()
  const list=screen.getByRole('list',{name:'Saved versions'})
  const rows=within(list).getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(rows[0]).toHaveTextContent('Version 2CurrentApproved')
  expect(rows[1]).toHaveTextContent('Version 1Draft')
  fireEvent.click(screen.getByRole('button',{name:'Compare version 1'}))
  expect(await screen.findByText('Document text unchanged.')).toBeInTheDocument()
  expect(screen.getByText('Status: draft → approved')).toBeInTheDocument()
  expect(libraryHistory).not.toHaveBeenCalled()
  expect(libraryVersion).not.toHaveBeenCalled()
  expect(changeLibrary).not.toHaveBeenCalled()
})

test('each version opens in place and highlights differences without replacing the list',async()=>{
  const item=samples(site)[1]
  render(<TemplateDetail source={source} kind="template" item={item}/>)
  tab('History')
  expect(screen.getAllByRole('button',{name:/View version/})).toHaveLength(3)
  fireEvent.click(screen.getByRole('button',{name:'View version 1'}))
  expect(await screen.findByRole('region',{name:'Version 1 text'})).toHaveTextContent('confidential')
  fireEvent.click(screen.getByRole('button',{name:'Compare version 1'}))
  expect(screen.getByRole('region',{name:'Version changes'})).toHaveTextContent('one year')
  expect(screen.getByText('Page size: A4 → Letter')).toBeInTheDocument()
  expect(screen.getByText('Recipient roles or fields changed')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'View version 3'}))
  expect(screen.queryByRole('region',{name:'Version changes'})).toBeNull()
  expect(screen.getByRole('region',{name:'Version 3 text'})).toHaveTextContent('one year')
  expect(screen.getAllByRole('button',{name:/View version/})).toHaveLength(3)
})

test('older pages append from the last saved revision and only the opened snapshot loads',async()=>{
  const item={...samples(site)[3],revision:81}
  const rows=Array.from({length:50},(_,i)=>({...item,revision:80-i}))
  const oldest={...item,revision:4,body:'First available version'}
  jest.mocked(libraryHistory).mockResolvedValueOnce({data:{rows,more:true}})
    .mockResolvedValueOnce({error:'Try again.'}).mockResolvedValueOnce({data:{rows:[oldest],more:false}})
  jest.mocked(libraryVersion).mockResolvedValueOnce({data:oldest})
  render(<TemplateDetail source={live} kind="clause" item={item}/>)
  tab('History')
  fireEvent.click(await screen.findByText('Load older versions'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again.')
  expect(screen.getByText('Version 31')).toBeInTheDocument()
  fireEvent.click(screen.getByText('Retry'))
  expect(await screen.findByText('Version 4')).toBeInTheDocument()
  expect(screen.getByText('Version 81')).toBeInTheDocument()
  expect(libraryHistory).toHaveBeenLastCalledWith(live,{id:item.id,revision:31})
  expect(libraryVersion).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'View version 4'}))
  expect(await screen.findByText(oldest.body)).toBeInTheDocument()
  expect(libraryVersion).toHaveBeenCalledWith(live,{id:item.id,revision:4})
  expect(screen.queryByText('Load older versions')).toBeNull()
})

test('a single revision is visible without an empty selector or a history request',()=>{
  const item=samples(site)[2]
  render(<TemplateDetail source={live} item={item} kind="template"/>)
  tab('History')
  expect(screen.getByText('Version 1')).toBeInTheDocument()
  expect(screen.getByText('No earlier versions available.')).toBeInTheDocument()
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(libraryHistory).not.toHaveBeenCalled()
})

test('template links show approved updates without silently replacing text, and clauses link back',async()=>{
  const [template,,,notice]=samples(site)
  const view=render(<TemplateDetail source={source} item={template} kind="template"/>)
  tab('Clauses')
  expect(await screen.findByText('Update available')).toBeInTheDocument()
  expect(screen.getByRole('link',{name:'Written notice'})).toHaveAttribute('href',`/contracts/templates/${notice.id}?revision=5`)
  fireEvent.click(screen.getByText('Compare v5'))
  expect(await screen.findByRole('region',{name:'Clause changes'})).toHaveTextContent('acknowledged')
  expect(screen.queryByText('Apply v5 to draft')).toBeNull()
  view.unmount()
  render(<TemplateDetail source={source} item={notice} kind="clause"/>)
  tab('Templates')
  expect(await screen.findByRole('link',{name:/Membership renewal/})).toHaveAttribute('href',`/contracts/templates/${template.id}?revision=2`)
  expect(clauseHeads).not.toHaveBeenCalled()
  expect(usingTemplates).not.toHaveBeenCalled()
  expect(readLibrary).not.toHaveBeenCalled()
})

test('a draft saves version updates, order, local text and requirements without changing the clause',async()=>{
  const [template,,,notice]=samples(site)
  const item={...template,status:'draft' as const}
  jest.mocked(clauseHeads).mockResolvedValueOnce({data:samples(site).filter(c=>c.kind==='clause')})
  jest.mocked(readLibrary).mockResolvedValueOnce({data:notice})
  jest.mocked(changeLibrary).mockResolvedValueOnce({data:{id:item.id,revision:3}})
  render(<TemplateDetail source={live} item={item} kind="template"/>)
  fireEvent.click(screen.getByRole('button',{name:'Edit'}))
  tab('Clauses')
  fireEvent.click(await screen.findByText('Compare v5'))
  fireEvent.click(await screen.findByText('Apply v5 to draft'))
  fireEvent.click(screen.getByLabelText('Move Scope changes up'))
  fireEvent.click(screen.getByLabelText('Require Scope changes'))
  fireEvent.click(screen.getAllByText('Customize')[0])
  fireEvent.change(screen.getByLabelText('Template-only text'),{target:{value:'Only for this customer type.'}})
  tab('Preview')
  const preview=screen.getByRole('article',{name:'Page 1'})
  expect(preview).toHaveTextContent('Only for this customer type.')
  expect(preview).toHaveTextContent('acknowledged')
  expect(changeLibrary).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByText('Save template draft'))
  await waitFor(()=>expect(changeLibrary).toHaveBeenCalledWith(live,expect.objectContaining({
    body:template.body,clauses:[{...template.clauses![1],custom:'Only for this customer type.',required:true},pin(notice)],
  })))
  expect(template.clauses![0].revision).toBe(2)
  expect(template.clauses![1].custom).toBeNull()
})

test('picker creates and approves a separate clause before linking it without pasting into the base text',async()=>{
  const clause=samples(site)[3]
  const draft={...clause,status:'draft' as const,revision:4}
  jest.mocked(changeLibrary).mockResolvedValueOnce({data:{id:draft.id,revision:4}})
    .mockResolvedValueOnce({data:{id:clause.id,revision:5}})
    .mockResolvedValueOnce({data:{id:'new-template',revision:1}})
  jest.mocked(readLibrary).mockResolvedValueOnce({data:draft}).mockResolvedValueOnce({data:clause})
  jest.mocked(clauseHeads).mockResolvedValueOnce({data:[clause]})
  render(<TemplateDetail source={live} kind="template"/>)
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Agreement'}})
  fireEvent.change(screen.getByLabelText('Reusable text'),{target:{value:'Base text'}})
  tab('Clauses')
  fireEvent.click(screen.getByText('Add clause'))
  fireEvent.click(screen.getByText('New clause'))
  const picker=within(screen.getByRole('group',{name:'Private site clause library'}))
  fireEvent.change(picker.getByLabelText('Reusable title'),{target:{value:clause.title}})
  fireEvent.change(picker.getByLabelText('Reusable text'),{target:{value:clause.body}})
  fireEvent.click(picker.getByRole('checkbox'))
  fireEvent.click(picker.getByText('Save clause draft'))
  fireEvent.click(await picker.findByText('Approve for reuse'))
  expect(picker.queryByText('Link clause')).toBeNull()
  fireEvent.click(picker.getByText('Confirm approve'))
  fireEvent.click(await picker.findByText('Link clause'))
  expect(await screen.findByText(/1\. Written notice/)).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText(/I verified/))
  fireEvent.click(screen.getByText('Save template draft'))
  await waitFor(()=>expect(changeLibrary).toHaveBeenLastCalledWith(live,expect.objectContaining({body:'Base text',clauses:[pin(clause)]})))
})

test('demo links can be added and removed without a remote write',async()=>{
  const item=samples(site)[0]
  const confirm=jest.spyOn(window,'confirm').mockReturnValue(true)
  try {
    render(<TemplateDetail source={source} item={item} kind="template"/>)
    fireEvent.click(screen.getByRole('button',{name:'Edit'}))
    tab('Clauses')
    fireEvent.click(screen.getByText('Add clause'))
    fireEvent.click(screen.getByText('Link Dispute resolution'))
    expect(await screen.findByText(/3\. Dispute resolution/)).toBeInTheDocument()
    fireEvent.click(screen.getAllByText('Unlink')[2])
    expect(await screen.findByText('Linked clauses · 2')).toBeInTheDocument()
    expect(changeLibrary).not.toHaveBeenCalled()
  } finally {confirm.mockRestore()}
})

test('selection cannot exclude required clauses and never duplicates original and customized wording',()=>{
  const [template,,,notice,draft]=samples(site)
  const [required,optional]=template.clauses!
  expect(compose(template,[required.id,optional.id])).toBe(`${template.body}\n\n${required.body}`)
  expect(compose({body:'Base',clauses:[{...pin(notice),custom:'Replacement'}]})).toBe('Base\n\nReplacement')
  expect(()=>pin(draft)).toThrow()
})

test('a saved template carries paper, variables and anonymous role positions',async()=>{
  jest.mocked(changeLibrary).mockResolvedValueOnce({data:{id:'saved',revision:1}})
  render(<TemplateDetail source={live} kind="template"/>)
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Agreement'}})
  fireEvent.change(screen.getByLabelText(/Page size/),{target:{value:'Legal'}})
  fireEvent.change(screen.getByLabelText(/Insert variable/),{target:{value:'{{lead.name}}'}})
  tab('Recipients')
  fireEvent.click(screen.getByText('Add recipient role'))
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByText('Add recipient role'))
  expect(screen.getByText('Save template draft')).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Role 2'),{target:{value:'approver'}})
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByText('Save template draft'))
  await waitFor(()=>expect(router.replace).toHaveBeenCalledWith('/contracts/templates/saved?revision=1'))
  expect(changeLibrary).toHaveBeenCalledWith(live,expect.objectContaining({body:'{{lead.name}}',paper_size:'Legal',signing_layout:[
    {role:'signer',fields:[expect.objectContaining({type:'signature',page:1})]},{role:'approver',fields:[]},
  ]}))
})

test('duplicate creates an independent unapproved draft with editable fields',async()=>{
  const item=samples(site)[0]
  jest.mocked(changeLibrary).mockResolvedValueOnce({data:{id:'copy',revision:1}})
  render(<TemplateDetail source={live} kind="template" item={item}/>)
  fireEvent.click(screen.getByRole('button',{name:'Duplicate'}))
  expect(changeLibrary).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Title')).toHaveValue(`Copy of ${item.title}`)
  expect(screen.queryByRole('tab',{name:'History'})).toBeNull()
  tab('Fields')
  fireEvent.change(screen.getAllByLabelText('x')[0],{target:{value:'15'}})
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByText('Save template draft'))
  await waitFor(()=>expect(router.replace).toHaveBeenCalledWith('/contracts/templates/copy?revision=1'))
  expect(changeLibrary).toHaveBeenCalledWith(live,expect.objectContaining({action:'save',item:undefined,body:item.body,clauses:item.clauses,paper_size:item.paper_size,
    signing_layout:[{role:'signer',fields:[expect.objectContaining({x:15})]},item.signing_layout![1]]}))
  expect(item.signing_layout![0].fields[0].x).toBe(10)
})

test.each(['draft','approved'] as const)('status widget confirms changes from %s against the current revision',async status=>{
  const item={...samples(site)[0],status}
  const confirm=jest.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  try {
    jest.mocked(changeLibrary).mockResolvedValueOnce({data:{id:item.id,revision:3}})
    render(<TemplateDetail source={live} kind="template" item={item}/>)
    const widget=screen.getByRole('group',{name:'Approval status'})
    const next=within(widget).getByRole('button',{name:status==='draft'?'Approved':'Draft'})
    fireEvent.click(next)
    expect(changeLibrary).not.toHaveBeenCalled()
    fireEvent.click(next)
    expect(changeLibrary).toHaveBeenCalledWith(live,{action:status==='draft'?'approve':'withdraw',item:{id:item.id,revision:2}})
    await waitFor(()=>expect(router.replace).toHaveBeenCalledWith(`/contracts/templates/${item.id}?revision=3`))
  } finally {confirm.mockRestore()}
})

test('editing an approved revision confirms withdrawal before opening its next draft',async()=>{
  const item=samples(site)[0]
  const confirm=jest.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  try {
    jest.mocked(changeLibrary).mockResolvedValueOnce({data:{id:item.id,revision:3}})
    render(<TemplateDetail source={live} kind="template" item={item}/>)
    const edit=screen.getByRole('button',{name:'Edit'})
    fireEvent.click(edit)
    expect(changeLibrary).not.toHaveBeenCalled()
    fireEvent.click(edit)
    expect(changeLibrary).toHaveBeenCalledWith(live,{action:'withdraw',item:{id:item.id,revision:2}})
    await waitFor(()=>expect(router.replace).toHaveBeenCalledWith(`/contracts/templates/${item.id}?revision=3&edit=1`))
  } finally {confirm.mockRestore()}
})

test('draft clauses open directly for editing without signing tabs',()=>{
  const item=samples(site).find(i=>i.kind==='clause' && i.status==='draft')!
  render(<TemplateDetail source={live} kind="clause" item={item}/>)
  fireEvent.click(screen.getByRole('button',{name:'Edit'}))
  expect(screen.getByLabelText('Reusable text')).toHaveValue(item.body)
  expect(screen.queryByRole('tab',{name:'Recipients'})).toBeNull()
  expect(screen.queryByRole('tab',{name:'Fields'})).toBeNull()
  expect(changeLibrary).not.toHaveBeenCalled()
})

test('demo editing and duplication cannot persist changes',()=>{
  const item=samples(site)[0]
  render(<TemplateDetail source={source} kind="template" item={item}/>)
  for (const name of ['Edit','Duplicate']) {
    fireEvent.click(screen.getByRole('button',{name}))
    expect(screen.getByText(/Changes will not be saved/)).toBeInTheDocument()
    expect(screen.queryByText('Save template draft')).toBeNull()
    fireEvent.click(screen.getByText('Cancel'))
  }
  expect(changeLibrary).not.toHaveBeenCalled()
})

test('only approved templates link to a new contract, pinned to the approved revision',()=>{
  const item=samples(site)[0]
  const view=render(<TemplateDetail source={live} kind="template" item={item}/>)
  expect(screen.getByRole('link',{name:'Use template'})).toHaveAttribute('href',`/contracts/new?template=${item.id}&revision=2`)
  view.rerender(<TemplateDetail source={live} kind="template" item={{...item,status:'draft'}}/>)
  expect(screen.queryByText('Use template')).toBeNull()
})

test('linked values require review, missing values stay unresolved, replacements are literal',async()=>{
  const body='{{lead.name}} · {{employee.name}}'
  const onChange=jest.fn()
  jest.mocked(loadValues).mockResolvedValue({data:{'{{lead.name}}':'Sam'}})
  render(<FillVariables source={live} lead="lead" plan="" body={body} onChange={onChange}/>)
  fireEvent.click(screen.getByText('Load linked values'))
  expect(await screen.findByDisplayValue('Sam')).toBeInTheDocument()
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Apply values'))
  expect(onChange).toHaveBeenCalledWith('Sam · {{employee.name}}')
  expect(fillVariables(body,{'{{lead.name}}':'$&'})).toBe('$& · {{employee.name}}')
})

test('signing layouts reject identity data and collisions and never provide email addresses',()=>{
  const [slot]=samples(site)[0].signing_layout!
  expect(layoutSchema.safeParse([{...slot,email:'someone@example.test'}]).success).toBe(false)
  expect(layoutSchema.safeParse([slot,slot]).success).toBe(false)
  expect(partiesFor(['Buyer','Manager'],[slot,{role:'approver',fields:[]}])[1]).toEqual({name:'Manager',email:'',role:'approver',fields:[]})
})