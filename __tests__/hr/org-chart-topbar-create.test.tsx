import '@testing-library/jest-dom'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { TopBar } from '@/app/components/navigation/TopBar'
import OrganizationChartTopBarAction from '@/app/components/navigation/OrganizationChartTopBarAction'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { EMPLOYEE_PROFILE_CREATED } from '@/app/hr/employee-profile-events'
import { provisionEmployee, readBranches, readOrgDepartments, readOrgDirectory } from '@/app/hr/people-actions'
import OrganizationChart from '@/app/organization-chart/page'

const site = '00000000-0000-4000-8000-000000000001'
const actor = '00000000-0000-4000-8000-000000000002'
const id = '00000000-0000-4000-8000-000000000003'
const scope = {site, actor}
const mockSite = {currentSite: {id: site}, requestScope: {siteId: site, actorId: actor}, isLoading: false}
const mockAccess = {isReady: true, isSiteAdmin: true, canAccessNavKey: jest.fn(), verifiedWorkspaceLists: {siteId: site, actorId: actor, isAdmin: true}}
const mockAuth = {user: {id: actor, is_anonymous: false}, isLoading: false}
const mockPermissions = {siteId: site, capabilities: {role:'admin'}, can: jest.fn()}
let mockStartup = false
jest.mock('@/app/components/auth/auth-context', () => ({useAuthContext: () => mockAuth}))
jest.mock('@/app/context/SiteContext', () => ({useSite: () => mockSite}))
jest.mock('@/app/context/ScreenAccessContext', () => ({useScreenAccess: () => mockAccess, useOptionalScreenAccess: () => mockAccess}))
jest.mock('@/app/context/PermissionContext', () => ({useOptionalPermissions: () => mockPermissions}))
jest.mock('@/app/hr/people-actions', () => ({
  readBranches: jest.fn(), provisionEmployee: jest.fn(), readOrgDirectory: jest.fn(), readOrgDepartments: jest.fn(),
}))
jest.mock('@/app/context/LayoutContext', () => ({useLayout: () => ({sidebarWidth: 256})}))
jest.mock('@/app/components/navigation/TopBarTitle', () => ({TopBarTitle: () => null}))
jest.mock('@/app/components/navigation/TopBarActions', () => ({TopBarActions: () => null}))
jest.mock('@/app/components/navigation/PosTopBarActions', () => ({PosTopBarActions: () => null}))
jest.mock('@/app/components/navigation/PosTopBarSync', () => ({PosTopBarSync: () => null}))
jest.mock('@/app/workspace-preview/WorkspaceStartupBoundary', () => ({useWorkspaceStartup: () => mockStartup}))

function toolbar(locale: 'en' | 'es' = 'en') {
  return <LocalizationProvider preferredLocale={locale}><TopBar title="Workspace" isCollapsed /></LocalizationProvider>
}
function action() { return <LocalizationProvider preferredLocale="en"><OrganizationChartTopBarAction /></LocalizationProvider> }
beforeAll(() => {
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
})
beforeEach(() => {
  jest.clearAllMocks(); localStorage.clear(); mockStartup = false
  jest.mocked(usePathname).mockReturnValue('/organization-chart')
  Object.assign(mockSite, {currentSite: {id: site}, requestScope: {siteId: site, actorId: actor}, isLoading: false})
  Object.assign(mockAccess, {isReady: true, verifiedWorkspaceLists: {siteId: site, actorId: actor, isAdmin: true}})
  Object.assign(mockAuth, {user: {id: actor, is_anonymous: false}, isLoading: false})
  mockPermissions.siteId = site; mockPermissions.can.mockReturnValue(true)
  mockAccess.canAccessNavKey.mockImplementation(key => key === 'organizationChart')
  jest.mocked(readBranches).mockResolvedValue([{id, name:'North'}])
  jest.mocked(provisionEmployee).mockResolvedValue(id)
})

it('opens from the chart header only, provisions an HR profile and notifies its own scope after success', async () => {
  jest.mocked(usePathname).mockReturnValue('/hr')
  const view = render(toolbar('es'))
  expect(screen.queryByRole('button', {name:'Agregar empleado'})).toBeNull()
  jest.mocked(usePathname).mockReturnValue('/organization-chart'); mockStartup = true
  view.rerender(toolbar('es')); expect(screen.queryByRole('button', {name:'Agregar empleado'})).toBeNull()
  mockStartup = false; view.rerender(toolbar('es'))
  const trigger = await screen.findByRole('button', {name:'Agregar empleado'})
  expect(trigger.closest('[data-topbar]')).not.toBeNull()
  expect(readBranches).not.toHaveBeenCalled(); fireEvent.click(trigger)
  expect(screen.getByRole('dialog', {name:'Agregar empleado'})).toHaveAccessibleDescription(/No se creará una cuenta/)
  fireEvent.change(await screen.findByLabelText('Nombre visible'), {target:{value:'River'}})
  expect(readBranches).toHaveBeenCalledWith(scope)
  const saved = jest.fn(); window.addEventListener(EMPLOYEE_PROFILE_CREATED, saved)
  try {
    let complete!: (result: string) => void
    jest.mocked(provisionEmployee).mockReturnValueOnce(new Promise(resolve => {complete = resolve}))
    fireEvent.click(screen.getByRole('button', {name:'Crear perfil solo de RR. HH.'}))
    expect(provisionEmployee).toHaveBeenCalledWith(scope, {name:'River', email:null, branch:null, enableAttendance:false})
    expect(screen.getByRole('button', {name:'Cerrar'})).toBeDisabled(); expect(saved).not.toHaveBeenCalled()
    await act(async () => {complete(id)})
    expect(saved).toHaveBeenCalledTimes(1); expect(saved.mock.calls[0][0].detail).toEqual(scope)
    expect(screen.getByRole('link')).toHaveAttribute('href', `/employee/${id}`)
  } finally { window.removeEventListener(EMPLOYEE_PROFILE_CREATED, saved) }
})

it('removes Add employee when navigating from the chart to an employee profile', async () => {
  const view = render(toolbar())
  expect(await screen.findByRole('button', {name: 'Add employee'})).toBeVisible()

  jest.mocked(usePathname).mockReturnValue(`/employee/${id}`)
  view.rerender(toolbar())
  expect(screen.queryByRole('button', {name: 'Add employee'})).not.toBeInTheDocument()

  jest.mocked(usePathname).mockReturnValue('/organization-chart')
  view.rerender(toolbar())
  expect(await screen.findByRole('button', {name: 'Add employee'})).toBeVisible()
})

it('opens the full form in Cowork Demo and reports read-only only on submit, without reaching the backend', async () => {
  const demoSiteId = 'demo-habituall'
  localStorage.setItem('currentSiteId', demoSiteId)
  Object.assign(mockSite, {currentSite: {id: demoSiteId}, requestScope: undefined})
  Object.assign(mockAccess, {verifiedWorkspaceLists: undefined})

  render(<LocalizationProvider preferredLocale="es">
    <TopBar title="Empleados" isCollapsed />
    <OrganizationChart />
  </LocalizationProvider>)
  expect(screen.getByRole('link', {name: 'Elena Luna'})).toBeVisible()
  expect(screen.queryByText(/Vista previa de solo lectura/)).not.toBeInTheDocument()
  const trigger = await screen.findByRole('button', {name: 'Agregar empleado'})
  expect(trigger.closest('[data-topbar]')).not.toBeNull()
  fireEvent.click(trigger)
  expect(screen.getByRole('dialog', {name: 'Agregar empleado'})).toHaveAccessibleDescription(/No se creará una cuenta/)
  expect(screen.queryByRole('alert')).toBeNull()
  const name = screen.getByLabelText('Nombre visible')
  fireEvent.change(name, {target: {value: 'River'}})
  expect(screen.getByRole('option', {name: 'Studio Roma'})).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', {name: 'Crear perfil solo de RR. HH.'}))
  expect(screen.getByRole('alert')).toHaveTextContent(/solo lectura/)
  expect(name).toHaveValue('River')
  expect(screen.queryByRole('link', {name: 'Abrir ficha del empleado'})).toBeNull()
  expect(readBranches).not.toHaveBeenCalled()
  expect(provisionEmployee).not.toHaveBeenCalled()
})

it('refreshes the open chart after a profile is created from the top bar', async () => {
  jest.mocked(readOrgDepartments).mockResolvedValue([])
  jest.mocked(readOrgDirectory)
    .mockResolvedValueOnce({employees: [], managers: [], assignments: [], more: false})
    .mockResolvedValue({employees: [{
      id, display_name: 'River', employment_active: true, employee_number: null, job_title: null,
      location_id: null, department: null, manager_id: null, needs_reassignment: false,
    }], managers: [], assignments: [], more: false})

  render(<LocalizationProvider preferredLocale="en">
    <TopBar title="Workspace" isCollapsed />
    <OrganizationChart />
  </LocalizationProvider>)
  const heading = await screen.findByRole('heading', {name: 'No active employees'})
  const empty = heading.closest<HTMLElement>('[data-empty-state]')!
  expect(empty).toHaveAttribute('data-empty-state', 'fancy')
  expect(empty).toHaveTextContent('keep a team directory')
  expect(within(empty).queryByRole('button')).not.toBeInTheDocument()
  const create = await screen.findByRole('button', {name: 'Add employee'})
  expect(create.closest('[data-topbar]')).not.toBeNull()
  fireEvent.click(create)
  fireEvent.change(await screen.findByLabelText('Display name'), {target: {value: 'River'}})
  fireEvent.click(screen.getByRole('button', {name: 'Create HR-only profile'}))
  await screen.findByRole('link', {name: 'Open employee profile'})
  fireEvent.click(screen.getByRole('button', {name: 'Close'}))
  expect(await screen.findByRole('link', {name: 'River'})).toHaveAttribute('href', `/employee/${id}`)
  expect(readOrgDirectory).toHaveBeenLastCalledWith(scope, {status: 'active', department: null, search: ''}, 0)
})

it('lets an admin retry a failed branch read without leaving the modal', async () => {
  jest.mocked(readBranches).mockRejectedValueOnce(new Error('Unavailable'))
  render(action())
  fireEvent.click(screen.getByRole('button', {name: 'Add employee'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load branches')
  fireEvent.click(screen.getByRole('button', {name: 'Retry'}))
  expect(await screen.findByLabelText('Display name')).toBeVisible()
  expect(screen.getByRole('option', {name: 'North'})).toBeInTheDocument()
  expect(readBranches).toHaveBeenCalledTimes(2)
  expect(provisionEmployee).not.toHaveBeenCalled()
})

it('explains the employee directory in Spanish when the All tab has no profiles', async () => {
  jest.mocked(readOrgDepartments).mockResolvedValue([])
  jest.mocked(readOrgDirectory).mockResolvedValue({ employees: [], managers: [], assignments: [], more: false })
  render(<LocalizationProvider preferredLocale="es"><OrganizationChart /></LocalizationProvider>)
  await screen.findByRole('heading', { name: 'No hay empleados activos' })
  const all = screen.getByRole('tab', { name: 'Todos' })
  fireEvent.mouseDown(all, { button: 0, ctrlKey: false })
  const empty = (await screen.findByRole('heading', { name: 'Aún no hay empleados' })).closest<HTMLElement>('[data-empty-state]')!
  expect(empty).toHaveTextContent('configurar la asistencia es opcional')
  expect(within(empty).queryByRole('button')).not.toBeInTheDocument()
})

it('selects attendance by default once the claim email and primary branch are present', async () => {
  render(action())
  fireEvent.click(screen.getByRole('button', {name: 'Add employee'}))
  const name = await screen.findByLabelText('Display name')
  const email = screen.getByLabelText('Claim email')
  const branch = screen.getByLabelText('Primary branch')
  const attendance = screen.getByRole('checkbox', {name: /Authorize attendance/})
  expect(attendance).not.toBeChecked()
  expect(email).not.toBeRequired()
  expect(branch).not.toBeRequired()

  fireEvent.change(name, {target: {value: 'River'}})
  fireEvent.change(email, {target: {value: 'river@example.com'}})
  expect(attendance).not.toBeChecked()
  fireEvent.change(branch, {target: {value: id}})
  expect(attendance).toBeChecked()
  expect(email).toBeRequired()
  expect(branch).toBeRequired()
  fireEvent.click(screen.getByRole('button', {name: 'Create with attendance authorization'}))

  expect(provisionEmployee).toHaveBeenCalledWith(scope, {
    name: 'River', email: 'river@example.com', branch: id, enableAttendance: true,
  })
  await screen.findByRole('link', {name: 'Open employee profile'})
  expect(attendance).not.toBeChecked()
})

it('preserves an explicit HR-only choice even after changing the email', async () => {
  render(action())
  fireEvent.click(screen.getByRole('button', {name: 'Add employee'}))
  fireEvent.change(await screen.findByLabelText('Display name'), {target: {value: 'River'}})
  fireEvent.change(screen.getByLabelText('Primary branch'), {target: {value: id}})
  const email = screen.getByLabelText('Claim email')
  fireEvent.change(email, {target: {value: 'river@example.com'}})
  const attendance = screen.getByRole('checkbox', {name: /Authorize attendance/})
  expect(attendance).toBeChecked()
  fireEvent.click(attendance)
  fireEvent.change(email, {target: {value: 'other@example.com'}})
  expect(attendance).not.toBeChecked()
  fireEvent.click(screen.getByRole('button', {name: 'Create HR-only profile'}))
  await screen.findByRole('link', {name: 'Open employee profile'})
  expect(provisionEmployee).toHaveBeenCalledWith(scope, {name: 'River', email: 'other@example.com', branch: id, enableAttendance: false})
})

it('keeps a failed save editable without notifying, and retires the dialog on actor change', async () => {
  jest.mocked(provisionEmployee).mockRejectedValueOnce(new Error('Denied'))
  const saved = jest.fn(); window.addEventListener(EMPLOYEE_PROFILE_CREATED, saved)
  try {
    const view = render(action()); fireEvent.click(screen.getByRole('button', {name:'Add employee'}))
    fireEvent.change(await screen.findByLabelText('Display name'), {target:{value:'River'}})
    fireEvent.click(screen.getByRole('button', {name:'Create HR-only profile'}))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Could not confirm/))
    expect(saved).not.toHaveBeenCalled(); expect(screen.getByLabelText('Display name')).toHaveValue('River')
    mockAuth.user.id = id; mockSite.requestScope.actorId = id; mockAccess.verifiedWorkspaceLists.actorId = id
    view.rerender(action()); expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', {name:'Add employee'}))
    expect(await screen.findByLabelText('Display name')).toHaveValue(''); expect(readBranches).toHaveBeenLastCalledWith({site, actor:id})
  } finally { window.removeEventListener(EMPLOYEE_PROFILE_CREATED, saved) }
})

it.each([
  ['site loading', () => { mockSite.isLoading = true }],
  ['demo site', () => { mockSite.currentSite.id = mockSite.requestScope.siteId = 'demo-1' }],
  ['wrong selected site', () => { mockSite.requestScope.siteId = id }],
  ['anonymous actor', () => { mockAuth.user.is_anonymous = true }],
  ['wrong actor', () => { mockAuth.user.id = id }],
  ['access pending', () => { mockAccess.isReady = false }],
  ['blocked screen', () => { mockAccess.canAccessNavKey.mockReturnValue(false) }],
  ['read-only permission', () => { mockPermissions.can.mockReturnValue(false) }],
  ['stale permissions', () => { mockPermissions.siteId = id }],
  ['restricted location', () => { Object.assign(mockAccess, {verifiedWorkspaceLists: undefined}) }],
  ['non-admin', () => { mockAccess.verifiedWorkspaceLists.isAdmin = false }],
  ['foreign grant', () => { mockAccess.verifiedWorkspaceLists.actorId = id }],
] as const)('offers no action and performs no branch reads for %s', (_, deny) => {
  deny(); render(action()); expect(screen.queryByRole('button')).toBeNull(); expect(readBranches).not.toHaveBeenCalled()
})
it('renders a form-shaped branch wait, restores focus on cancel and drops late saves after a scope switch', async()=>{
  let branches!: (rows:[])=>void, complete!: (value:string)=>void
  jest.mocked(readBranches).mockReturnValueOnce(new Promise(resolve=>{branches=resolve}))
  const view=render(action()), trigger=screen.getByRole('button',{name:'Add employee'})
  fireEvent.click(trigger)
  expect(screen.getByRole('status',{name:/Loading HR records/})).toHaveAttribute('aria-busy','true')
  expect(screen.queryByRole('textbox')).toBeNull()
  await act(async()=>branches([]));fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
  await waitFor(()=>expect(trigger).toHaveFocus());fireEvent.click(trigger)
  const name=await screen.findByLabelText('Display name');fireEvent.change(name,{target:{value:'A'}})
  const submit=screen.getByRole('button',{name:'Create HR-only profile'})
  expect(submit.closest('[data-slot="dialog-footer"]')).not.toBeNull()
  jest.mocked(provisionEmployee).mockReturnValueOnce(new Promise(resolve=>{complete=resolve}))
  const saved=jest.fn();window.addEventListener(EMPLOYEE_PROFILE_CREATED,saved)
  try {
    const form=name.closest('form')!;act(()=>{fireEvent.submit(form);fireEvent.submit(form)})
    expect(provisionEmployee).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document,{key:'Escape'});expect(screen.getByRole('dialog')).toBeVisible()
    mockAuth.user.id=id;mockSite.requestScope.actorId=id;mockAccess.verifiedWorkspaceLists.actorId=id;view.rerender(action())
    expect(screen.queryByRole('dialog')).toBeNull();await act(async()=>complete(id))
    expect(saved).not.toHaveBeenCalled();expect(screen.queryByRole('link')).toBeNull()
  } finally {window.removeEventListener(EMPLOYEE_PROFILE_CREATED,saved)}
})
