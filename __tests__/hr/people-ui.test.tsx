import '@testing-library/jest-dom'
import { fireEvent, render as renderUi, screen,waitFor, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { HrSettings } from '@/app/settings/hr-settings'
import { useSearchParams } from 'next/navigation'
import Chart from '@/app/organization-chart/page'
import { useSite } from '@/app/context/SiteContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { loadEmployerProfile, saveRecruitment } from '@/app/hr/recruitment/actions'
import * as api from '@/app/hr/people-actions'
import { previewCsv } from '@/app/hr/csv-preview'

jest.mock('@/app/context/LayoutContext',()=>({useLayout:()=>({sidebarWidth:256})}))
jest.mock('@/app/context/SiteContext',()=>({useSite:jest.fn()}))
jest.mock('@/app/context/ScreenAccessContext',()=>({useScreenAccess:jest.fn()}))
jest.mock('@/app/context/WorkspaceAccessSnapshot',()=>({useWorkspaceAccessSnapshot:jest.fn()}))
jest.mock('@/app/hr/recruitment/actions',()=>({loadEmployerProfile:jest.fn(),saveRecruitment:jest.fn()}))
jest.mock('@/app/hr/people-actions',()=>({ findManagers:jest.fn(),readDirectory:jest.fn(),readOrgDirectory:jest.fn(),readOrgDepartments:jest.fn(),readEnrollments:jest.fn(),readBranches:jest.fn(),importRoster:jest.fn(),preflightRoster:jest.fn(),provisionEmployee:jest.fn(),changeEmployee:jest.fn() }))
jest.mock('@/app/components/navigation/NavigationLink',()=>({NavigationLink:({href,children}:React.ComponentProps<'a'>)=><a href={href}>{children}</a>}))
jest.mock('@/app/components/ui/button',()=>({buttonVariants:()=>'',Button:({variant,...props}:React.ComponentProps<'button'>&{variant?:string})=><button data-variant={variant} {...props}/>}))
function render(element:React.ReactElement, locale='en') {
  return renderUi(element,{wrapper:({children})=><LocalizationProvider preferredLocale={locale}>{children}</LocalizationProvider>})
}
function selectTab(name:string) { fireEvent.mouseDown(screen.getByRole('tab',{name}),{button:0}) }
function selectDirectory(locale = 'en') {
  const spanish = locale === 'es'
  const selector = within(screen.getByRole('group',{name:spanish ? 'Vistas de la organización' : 'Organization views'}))
  fireEvent.click(selector.getByRole('button',{name:spanish ? 'Organigrama' : 'Org chart'}))
  const directory = selector.getByRole('button',{name:spanish ? 'Directorio' : 'Directory'})
  fireEvent.click(directory)
  expect(directory).toHaveAttribute('aria-pressed','true')
}
beforeAll(()=>{ global.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} } })
const site='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',id='00000000-0000-4000-8000-000000000003'
const scope={site,actor}
const demoSite='demo-ecom-es-456'
function selectDemo(selected=demoSite) {
  localStorage.setItem('currentSiteId',demoSite)
  ;(useSite as jest.Mock).mockReturnValue({currentSite:{id:selected}})
}
afterEach(()=>localStorage.removeItem('currentSiteId'))
beforeEach(()=>{
  jest.mocked(useWorkspaceAccessSnapshot).mockReturnValue(null)
  jest.clearAllMocks();(useSite as jest.Mock).mockReturnValue({currentSite:{id:site},requestScope:{siteId:site,actorId:actor}})
  ;(useScreenAccess as jest.Mock).mockReturnValue({isReady:true,isSiteAdmin:true,canAccessNavKey:()=>true})
  jest.mocked(api.readOrgDepartments).mockResolvedValue(['Operations','Finance']);jest.mocked(api.readBranches).mockResolvedValue([]);jest.mocked(api.readEnrollments).mockResolvedValue({employees:[],more:false})
  jest.mocked(api.readOrgDirectory).mockResolvedValue({employees:[], managers:[], assignments:[], more:false})
  window.history.replaceState(null, '', '/organization-chart')
  jest.mocked(useSearchParams).mockImplementation(() => new URLSearchParams(window.location.search) as ReturnType<typeof useSearchParams>)
})
it('renders no admin controls and schedules no reads for a mismatched site',()=>{
  ;(useSite as jest.Mock).mockReturnValue({currentSite:{id:site},requestScope:{siteId:id,actorId:actor}});render(<Chart/>);expect(screen.getByText(/unrestricted HR/)).toBeVisible();expect(api.readBranches).not.toHaveBeenCalled();expect(api.readEnrollments).not.toHaveBeenCalled()
})
it('filters the synthetic reporting lines and directory without a live scope or dossier links',async()=>{
  selectDemo()
  render(<Chart/>)
  expect(screen.getByText('Lucía Vega')).toBeVisible()
  expect(screen.getByRole('link',{name:'Diego Ríos'})).toHaveAttribute('href','/employee/de000002-0000-4000-8000-000000000002')
  expect(screen.queryByText('Noa Solís')).toBeNull()
  selectTab('All');fireEvent.click(screen.getByRole('button',{name:'Ventas'}))
  selectDirectory()
  expect(screen.queryByText('EMP-001')).toBeNull();expect(screen.getByText('EMP-002')).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Search employees'}))
  fireEvent.change(screen.getByRole('textbox',{name:'Search employees'}),{target:{value:'EMP-003'}})
  await waitFor(()=>expect(screen.queryByText('EMP-002')).toBeNull());selectTab('Terminated')
  expect(screen.getByText('Noa Solís')).toBeVisible()
  expect(screen.queryByRole('button',{name:'Manage employee'})).toBeNull()
  expect(document.querySelector('a[href^="/hr/dossier/"]')).toBeNull()
  Object.values(api).filter(jest.isMockFunction).forEach(action=>expect(action).not.toHaveBeenCalled())
})
it('collapses only the selected reporting branch and restores its profile links', async()=>{
  const employee = { employment_active:true, employee_number:null, job_title:null, location_id:null, department:null, needs_reassignment:false }
  jest.mocked(api.readOrgDirectory).mockResolvedValue({ employees:[
    {...employee,id:'lead',display_name:'Taylor',manager_id:null},
    {...employee,id:'manager',display_name:'Morgan',manager_id:'lead'},
    {...employee,id:'report',display_name:'Casey',manager_id:'manager'},
    {...employee,id:'peer',display_name:'Riley',manager_id:'lead'},
  ], managers:[], assignments:[], more:false })
  render(<Chart/>)
  const lead = await screen.findByRole('button',{name:'Taylor: Direct reports on this page: 2'})
  const manager = screen.getByRole('button',{name:'Morgan: Direct reports on this page: 1'})
  expect(lead).toHaveAttribute('aria-expanded','true')
  expect(document.getElementById(manager.getAttribute('aria-controls')!)).toContainElement(screen.getByRole('link',{name:'Casey'}))
  fireEvent.click(manager)
  expect(manager).toHaveAttribute('aria-expanded','false')
  expect(screen.queryByRole('link',{name:'Casey'})).toBeNull()
  expect(screen.getByRole('link',{name:'Riley'})).toBeVisible()
  fireEvent.click(lead)
  expect(screen.queryByRole('link',{name:'Riley'})).toBeNull()
  fireEvent.click(lead)
  expect(manager).toHaveAttribute('aria-expanded','false')
  fireEvent.click(manager)
  expect(screen.getByRole('link',{name:'Casey'})).toHaveAttribute('href','/employee/report')
})
it.each(['demo-unknown','demo-habituall'])('does not expose another fixture for an unknown or mismatched selection (%s)',selected=>{
  selectDemo(selected)
  if(selected==='demo-unknown') localStorage.setItem('currentSiteId',selected)
  render(<Chart/>)
  expect(screen.getByRole('alert')).toBeVisible();expect(screen.queryByRole('tab')).toBeNull()
  expect(api.readBranches).not.toHaveBeenCalled();expect(api.readOrgDirectory).not.toHaveBeenCalled()
})
async function chooseAction(name:string,action:string) {
  const opener=await screen.findByRole('button',{name})
  fireEvent.keyDown(opener,{key:'Enter'})
  fireEvent.click(await screen.findByRole('menuitem',{name:action}))
  return opener
}

it('reviews synthetic enrollments without mutation forms or backend reads, then drops them on mismatch',async()=>{
  selectDemo();const view=render(<Chart/>);selectTab('Pending')
  expect(screen.queryByRole('button',{name:'Import employees'})).toBeNull()
  await chooseAction('Action: Sam Rivera','Review');expect(screen.getByRole('dialog')).toHaveTextContent('Warehouse CDMX')
  expect(screen.queryByLabelText('Decision for Sam Rivera')).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
  fireEvent.change(screen.getByLabelText('Enrollment state'),{target:{value:'active'}})
  await chooseAction('Action: Diego Ríos','Review')
  expect(screen.getByRole('dialog')).toHaveTextContent('Store Polanco');expect(screen.queryByText('Open employee dossier')).toBeNull()
  expect(screen.queryByRole('tab',{name:'Onboarding'})).toBeNull()
  ;(useSite as jest.Mock).mockReturnValue({currentSite:{id:site},requestScope:{siteId:site,actorId:actor}})
  view.rerender(<Chart/>);expect(screen.queryByRole('dialog')).toBeNull();expect(screen.getByRole('alert')).toBeVisible()
  Object.values(api).filter(jest.isMockFunction).forEach(action=>expect(action).not.toHaveBeenCalled())
})
it('preflights the parsed file and confirms only new stable identities',async()=>{
  jest.mocked(api.preflightRoster).mockResolvedValue(['missing_email','new','pending','conflict','existing']);jest.mocked(api.importRoster).mockResolvedValue(['created']);render(<Chart/>)
  const action=await screen.findByRole('button',{name:'Import employees'})
  expect(action.closest('[data-toolbar-actions]')).not.toBeNull()
  expect(screen.queryByLabelText('Or paste CSV')).toBeNull()
  fireEvent.click(action)
  expect(screen.getByRole('dialog',{name:'Import employees'})).toBeVisible()
  const input=await screen.findByLabelText('Or paste CSV'), preview=()=>fireEvent.click(screen.getByText('Preview roster'))
  const csv='display_name,email,location_id\n"Casey, Jay",,\nSky,sky@example.org,\nAlex,a@example.org,\nPat,p@example.org,\nJo,j@example.org,'
  fireEvent.change(input,{target:{value:csv}});preview();expect(await screen.findByText(/No stable email/)).toBeVisible();expect(screen.getByText(/Pending applicant/)).toBeVisible();expect(screen.getByText(/Potential identity/)).toBeVisible();expect(screen.getByText(/Already profiled/)).toBeVisible();expect(api.importRoster).not.toHaveBeenCalled()
  fireEvent.change(input,{target:{value:csv+'x'}});expect(screen.queryByText(/Confirm 1 HR-only/)).toBeNull();preview();expect(screen.getByText(/check the name/)).toBeVisible()
  fireEvent.change(input,{target:{value:csv}});preview();fireEvent.click(await screen.findByText(/Confirm 1 HR-only/));expect(await screen.findByText(/1 profiles created/)).toBeVisible();expect(api.importRoster).toHaveBeenCalledWith(scope,[{name:'Sky',email:'sky@example.org',branch:null}]);expect(screen.queryByText('Authorize capacity')).toBeNull()
  await waitFor(()=>expect(api.readOrgDirectory).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(action)
  expect(screen.getByLabelText('Or paste CSV')).toHaveValue('')
})
it('links both employee and off-page manager by real profile IDs, and requests the next directory page',async()=>{
  jest.mocked(api.readOrgDirectory).mockResolvedValue({employees:[{id,display_name:'Casey',employment_active:true,employee_number:null,job_title:null,location_id:null,department:null,manager_id:actor,needs_reassignment:false}],managers:[{id:actor,display_name:'Morgan'}],assignments:[],more:true})
  render(<Chart/>);expect(await screen.findByRole('link',{name:'Casey'})).toHaveAttribute('href',`/employee/${id}`);expect(screen.getByRole('link',{name:'Morgan'})).toHaveAttribute('href',`/employee/${actor}`)
  selectDirectory();expect(screen.getByRole('button',{name:'Action: Casey'})).toBeVisible();fireEvent.click(screen.getByText('Next'));await waitFor(()=>expect(api.readOrgDirectory).toHaveBeenCalledWith(scope,{search:'',department:null,status:'active'},20))
})
it('rejects duplicate identity hints and unknown columns before import',()=>{
  expect(()=>previewCsv('display_name,email,location_id\nA,USER@example.org,\nB,user@example.org,')).toThrow('duplicate email');expect(()=>previewCsv('name,email,enable_attendance\nA,,true')).toThrow('Expected columns')
})
it('submits a reason and a selected branch for approval, then refreshes the enrollment queue',async()=>{
  jest.mocked(api.readBranches).mockResolvedValue([{id:actor,name:'North branch'}])
  jest.mocked(api.readEnrollments).mockResolvedValue({employees:[{id,display_name:'Claimant',last_employment_day:null,enrollment_state:'pending',employment_active:false,claimed:true,location_id:null,requested_location_id:actor,pending_reason:'review',request_channel:'web'}],more:false})
  render(<Chart/>);selectTab('Pending');await chooseAction('Action: Claimant','Review');fireEvent.change(await screen.findByLabelText('Decision for Claimant'),{target:{value:'active'}})
  expect(screen.getByLabelText('Approval branch')).toHaveValue(actor);expect(screen.queryByText('Open employee dossier')).toBeNull()
  fireEvent.change(screen.getByLabelText('Decision reason'),{target:{value:'Verified branch'}});fireEvent.click(screen.getByText('Record decision'))
  await waitFor(()=>expect(api.changeEmployee).toHaveBeenCalledWith(scope,{kind:'decision',employee:id,decision:'active',branch:actor,reason:'Verified branch'}));await waitFor(()=>expect(api.readEnrollments).toHaveBeenCalledTimes(2))
})
it('shows the pending queue in artifact mode without adding a toolbar',async()=>{
  window.history.replaceState(null,'','/organization-chart?tab=pending&artifact=true')
  render(<Chart/>)
  expect(await screen.findByText('No enrollments on this page')).toBeVisible()
  expect(screen.queryByRole('tablist')).toBeNull()
  expect(api.readEnrollments).toHaveBeenCalledWith(scope,'pending',0)
})
it('opens pending deep links without querying the employee directory and restores normal controls on exit',async()=>{
  window.history.replaceState(null,'','/organization-chart?tab=pending&source=billing')
  render(<Chart/>)
  expect(await screen.findByText('No enrollments on this page')).toBeVisible()
  expect(api.readEnrollments).toHaveBeenCalledWith(scope,'pending',0)
  expect(api.readOrgDirectory).not.toHaveBeenCalled()
  expect(api.readOrgDepartments).not.toHaveBeenCalled()
  expect(screen.queryByRole('button',{name:'Search employees'})).toBeNull()
  selectTab('Active')
  expect(window.location.search).toBe('?source=billing')
  expect(await screen.findByRole('button',{name:'Search employees'})).toBeVisible()
  expect(api.readOrgDirectory).toHaveBeenCalledWith(scope,{status:'active',department:null,search:''},0)
})
it('discards the preview and employee controls immediately when the selected site changes',async()=>{
  jest.mocked(api.preflightRoster).mockResolvedValue(['missing_email']);const page=render(<Chart/>);fireEvent.click(await screen.findByRole('button',{name:'Import employees'}));const input=await screen.findByLabelText('Or paste CSV')
  fireEvent.change(input,{target:{value:'display_name,email,location_id\nOld worker,,'}});fireEvent.click(screen.getByText('Preview roster'));expect(await screen.findByText(/Old worker ·/)).toBeVisible()
  ;(useSite as jest.Mock).mockReturnValue({currentSite:{id},requestScope:{siteId:id,actorId:actor}});page.rerender(<Chart/>);expect(screen.queryByText(/Old worker ·/)).toBeNull();expect(screen.queryByText(/Confirm 1 HR-only/)).toBeNull();fireEvent.click(await screen.findByRole('button',{name:'Import employees'}));expect(await screen.findByLabelText('Or paste CSV')).toHaveValue('')
})
it('requires an inclusive last day, and explains how to stop access if closed pay conflicts',async()=>{
  jest.mocked(api.readEnrollments).mockResolvedValue({employees:[{id,display_name:'Worker',last_employment_day:null,enrollment_state:'active',employment_active:true,claimed:true,location_id:actor,requested_location_id:actor,pending_reason:null,request_channel:'web'}],more:false})
  jest.mocked(api.changeEmployee).mockResolvedValue('closed_payroll_conflict')
  render(<Chart/>);selectTab('Pending');await chooseAction('Action: Worker','Review');fireEvent.change(await screen.findByLabelText('Decision for Worker'),{target:{value:'terminated'}})
  const date=screen.getByLabelText('Last employment day (inclusive)');expect(date).toBeRequired();expect(date).toHaveValue('')
  fireEvent.change(date,{target:{value:'2024-01-03'}});fireEvent.change(screen.getByLabelText('Decision reason'),{target:{value:'Review completed'}})
  fireEvent.click(screen.getByLabelText(/I confirm the last employment day/));fireEvent.click(screen.getByText('Record decision'))
  expect(await screen.findByRole('alert')).toHaveTextContent(/Deactivate attendance only/)
  expect(api.changeEmployee).toHaveBeenCalledWith(scope,{kind:'terminate',employee:id,lastDay:'2024-01-03',reason:'Review completed'})
})
it('filters the enrollment queue server-side and separates Spanish HR settings from review',async()=>{
  render(<Chart/>,'es');selectTab('Pendientes');expect(await screen.findByText('No hay inscripciones en esta página')).toBeVisible()
  expect(screen.queryByText('Inscripción por dominio corporativo')).toBeNull()
  fireEvent.change(screen.getByLabelText('Estado de inscripción'),{target:{value:'active'}})
  await waitFor(()=>expect(api.readEnrollments).toHaveBeenCalledWith(scope,'active',0))
  expect(screen.queryByRole('tab',{name:'Configuración'})).toBeNull()
  render(<HrSettings siteId={demoSite} demo />, 'es')
  expect(screen.getByPlaceholderText('company.example')).toBeDisabled()
  expect(screen.getByText('Perfil del empleador')).toBeVisible()
  expect(screen.getByLabelText('Publicar el perfil y todas las vacantes públicas abiertas')).toBeDisabled()
  expect(loadEmployerProfile).not.toHaveBeenCalled()
  expect(screen.getByText('Inscripción por dominio corporativo')).toBeVisible();expect(screen.queryByRole('button',{name:'Autorizar cupo'})).toBeNull()
})
it('edits an employee from the Spanish directory table with the selected record ID',async()=>{
  jest.mocked(api.readOrgDirectory).mockResolvedValue({employees:[{id,display_name:'Casey',employment_active:true,employee_number:'14',job_title:'Technician',location_id:null,department:null,manager_id:null,needs_reassignment:false}],managers:[],assignments:[],more:false})
  render(<Chart/>,'es');selectDirectory('es');expect(await screen.findByRole('table',{name:'Directorio'})).toBeVisible()
  await chooseAction('Acción: Casey','Administrar empleado');fireEvent.change(screen.getByLabelText('Departamento'),{target:{value:'Operations'}})
  fireEvent.click(screen.getByRole('button',{name:'Guardar perfil'}));await waitFor(()=>expect(api.changeEmployee).toHaveBeenCalledWith(scope,{kind:'directory',employee:id,name:'Casey',number:'14',title:'Technician',department:'Operations'}))
})
it('keeps corporate-domain settings bound to the selected workspace without capacity controls',async()=>{
  jest.mocked(api.readBranches).mockResolvedValue([{id:actor,name:'North'}])
  render(<HrSettings siteId={site} actorId={actor} demo={false}/>)
  expect(screen.queryByText('Authorize capacity')).toBeNull()
  fireEvent.change(await screen.findByLabelText('Corporate domain'),{target:{value:'corp.example'}})
  fireEvent.change(screen.getByLabelText('Domain rule branch'),{target:{value:actor}})
  fireEvent.change(screen.getByLabelText('Domain rule change'),{target:{value:'disable'}})
  fireEvent.click(screen.getByRole('button',{name:'Save domain rule'}))
  await waitFor(()=>expect(api.changeEmployee).toHaveBeenCalledWith(scope,{kind:'domain',domain:'corp.example',branch:actor,enabled:false}))
  expect(api.readEnrollments).not.toHaveBeenCalled()
  expect(loadEmployerProfile).not.toHaveBeenCalled()
  expect(screen.queryByText('Employer profile')).toBeNull()
})

function renderOwnerSettings() {
  jest.mocked(useWorkspaceAccessSnapshot).mockReturnValue({siteId:site,actor,retry:jest.fn(),
    read:{status:'ready',role:'owner',locationRestricted:false,blockedScreens:[]}})
  render(<SWRConfig value={{provider:()=>new Map()}}><HrSettings siteId={site} actorId={actor} demo={false}/></SWRConfig>)
}

it('publishes the employer profile independently of domain enrollment and uses the saved revision for edits',async()=>{
  const portal={slug:'company',name:'Company',notice:'Policy',about:'About',retention:90,talent:true,published:true}
  jest.mocked(loadEmployerProfile).mockResolvedValueOnce(null).mockResolvedValue({...portal,revision:id})
  jest.mocked(saveRecruitment).mockResolvedValueOnce(site).mockRejectedValueOnce(new Error('Conflict'))
  renderOwnerSettings()
  fireEvent.change(await screen.findByLabelText('Corporate domain'),{target:{value:'corp.example'}})
  fireEvent.change(await screen.findByLabelText('Public employer name'),{target:{value:' Company '}})
  expect(loadEmployerProfile).toHaveBeenCalledWith(scope)
  fireEvent.change(screen.getByLabelText(/Employer URL slug/),{target:{value:'company'}})
  fireEvent.change(screen.getByLabelText('About the employer'),{target:{value:'About'}})
  fireEvent.change(screen.getByLabelText('Privacy notice and retention policy'),{target:{value:'Policy'}})
  fireEvent.change(screen.getByRole('spinbutton'),{target:{value:'90'}})
  fireEvent.click(screen.getByLabelText('Accept spontaneous applications'))
  fireEvent.click(screen.getByLabelText('Publish the profile and all open public jobs'))
  fireEvent.click(screen.getByRole('button',{name:'Save employer profile'}))
  expect(await screen.findByText('Employer profile saved.')).toBeVisible()
  expect(saveRecruitment).toHaveBeenCalledWith(scope,{...portal,action:'portal',revision:undefined})
  expect(screen.getByLabelText(/Employer URL slug/)).toHaveAttribute('readonly')
  fireEvent.click(screen.getByLabelText('Publish the profile and all open public jobs'))
  fireEvent.click(screen.getByRole('button',{name:'Save employer profile'}))
  expect(await screen.findByRole('alert')).toHaveTextContent(/Could not confirm/)
  expect(saveRecruitment).toHaveBeenLastCalledWith(scope,{...portal,action:'portal',revision:id,published:false})
  expect(screen.getByLabelText('Corporate domain')).toHaveValue('corp.example')
  expect(api.changeEmployee).not.toHaveBeenCalled()
})

it('keeps enrollment usable when loading the employer profile fails',async()=>{
  jest.mocked(loadEmployerProfile).mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce(null)
  renderOwnerSettings()
  expect(await screen.findByRole('alert')).toHaveTextContent(/Could not load the employer profile/)
  expect(await screen.findByLabelText('Corporate domain')).toBeEnabled()
  fireEvent.click(screen.getByRole('button',{name:'Retry'}))
  expect(await screen.findByLabelText('Public employer name')).toBeEnabled()
})

it('combines department, status and the shared search, resetting pagination', async()=>{
  jest.mocked(api.readOrgDirectory).mockResolvedValue({employees:[],managers:[],assignments:[],more:false})
  render(<Chart/>)
  fireEvent.click(await screen.findByRole('button',{name:'Finance'}))
  selectTab('Terminated')
  fireEvent.click(screen.getByRole('button',{name:'Search employees'}))
  fireEvent.change(screen.getByRole('textbox',{name:'Search employees'}),{target:{value:'Rivera'}})
  await waitFor(()=>expect(api.readOrgDirectory).toHaveBeenLastCalledWith(scope,{search:'Rivera',department:'Finance',status:'terminated'},0))
  expect(await screen.findByRole('heading', { name: 'No employees match these filters.' })).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Clear search'}))
  selectTab('All')
  await waitFor(()=>expect(api.readOrgDirectory).toHaveBeenLastCalledWith(scope,{search:'',department:'Finance',status:'all'},0))
  expect(screen.queryByRole('navigation',{name:'Workforce'})).toBeNull()
})

it('keeps pending enrollment reads separate from failure and empty results',async()=>{
  let fail!:()=>void
  jest.mocked(api.readEnrollments).mockImplementationOnce(()=>new Promise((_,reject)=>{fail=()=>reject(new Error('denied'))}))
  render(<Chart/>);selectTab('Pending');await waitFor(()=>expect(api.readEnrollments).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('status',{name:'Loading HR records…'})).toHaveAttribute('aria-busy','true');expect(screen.queryByRole('table')).toBeNull()
  fail();expect(await screen.findByRole('alert')).toBeVisible();expect(screen.queryByRole('status')).toBeNull();expect(screen.queryByRole('table')).toBeNull()
})
it('submits only the selected directory edit, keeps close locked while saving and returns focus',async()=>{
  jest.mocked(api.readOrgDirectory).mockResolvedValue({employees:[{id,display_name:'River',employment_active:true,employee_number:null,job_title:null,location_id:null,department:null,manager_id:null,needs_reassignment:false}],managers:[],assignments:[],more:false})
  let finish!:()=>void;jest.mocked(api.changeEmployee).mockImplementationOnce(()=>new Promise(resolve=>{finish=()=>resolve(undefined)}))
  render(<Chart/>);await screen.findByRole('link',{name:'River'});selectDirectory();const opener=await chooseAction('Action: River','Manage employee')
  const editor=screen.getByRole('dialog',{name:'Manage River'});fireEvent.change(screen.getByLabelText('Job title'),{target:{value:'Lead'}})
  const save=screen.getByRole('button',{name:'Save directory fields'});expect(save.closest('[data-slot="dialog-footer"]')).not.toBeNull();fireEvent.click(save)
  fireEvent.submit(screen.getByLabelText('Job title').closest('form')!);expect(api.changeEmployee).toHaveBeenCalledTimes(1);expect(api.changeEmployee).toHaveBeenCalledWith(scope,{kind:'directory',employee:id,name:'River',number:'',title:'Lead',department:''})
  expect(editor).toHaveAttribute('aria-busy','true');expect(screen.getByRole('button',{name:'Cancel'})).toBeDisabled();finish()
  await waitFor(()=>expect(screen.getByRole('button',{name:'Cancel'})).toBeEnabled());fireEvent.keyDown(editor,{key:'Escape'});await waitFor(()=>expect(opener).toHaveFocus())
})

it.each(['denied','unavailable'])('does not show a permanent access skeleton for %s scope proof',status=>{
  const retryScreenScope=jest.fn();(useScreenAccess as jest.Mock).mockReturnValue({isReady:false,screenScopeStatus:status,retryScreenScope})
  render(<Chart/>);expect(screen.getByRole('alert')).toBeVisible();expect(screen.queryByRole('status')).toBeNull();expect(api.readBranches).not.toHaveBeenCalled()
  if(status==='unavailable'){fireEvent.click(screen.getByRole('button',{name:'Retry'}));expect(retryScreenScope).toHaveBeenCalledTimes(1)}
})

it('keeps manager search separate from the reporting-line and secondary-branch submit actions',async()=>{
  jest.mocked(api.readOrgDirectory).mockResolvedValue({employees:[{id,display_name:'River',employment_active:true,employee_number:null,job_title:null,location_id:null,department:null,manager_id:null,needs_reassignment:false}],managers:[],assignments:[],more:false})
  jest.mocked(api.readBranches).mockResolvedValue([{id:site,name:'North'}])
  let found!:()=>void;jest.mocked(api.findManagers).mockReturnValueOnce(new Promise(resolve=>{found=()=>resolve([{id:actor,display_name:'Taylor',employee_number:null}])}))
  render(<Chart/>);await screen.findByRole('link',{name:'River'});selectDirectory();await chooseAction('Action: River','Manage employee')
  const section=screen.getByRole('combobox',{name:'Manage employee'});fireEvent.change(section,{target:{value:'manager'}})
  fireEvent.change(screen.getByRole('textbox',{name:'Manager search'}),{target:{value:'Taylor'}});fireEvent.click(screen.getByRole('button',{name:'Find manager'}))
  expect(screen.getByRole('status',{name:'Searching…'})).toHaveAttribute('aria-busy','true');expect(api.changeEmployee).not.toHaveBeenCalled();found();await screen.findByRole('option',{name:/Taylor/})
  fireEvent.change(screen.getByRole('combobox',{name:'New direct manager'}),{target:{value:actor}});fireEvent.change(screen.getByLabelText('Effective date'),{target:{value:'2025-01-01'}})
  fireEvent.change(screen.getByLabelText('Reporting line reason'),{target:{value:'Role change'}});fireEvent.click(screen.getByRole('button',{name:'Save reporting line'}))
  expect(api.changeEmployee).toHaveBeenCalledWith(scope,{kind:'manager',employee:id,manager:actor,date:'2025-01-01',reason:'Role change'})
  await waitFor(()=>expect(section).toBeEnabled());fireEvent.change(section,{target:{value:'branch'}})
  fireEvent.change(screen.getByRole('combobox',{name:'Secondary branch'}),{target:{value:site}});fireEvent.click(screen.getByRole('button',{name:'Save branch assignment'}))
  expect(api.changeEmployee).toHaveBeenCalledWith(scope,{kind:'branch',employee:id,branch:site,add:true});await waitFor(()=>expect(section).toBeEnabled())
})
