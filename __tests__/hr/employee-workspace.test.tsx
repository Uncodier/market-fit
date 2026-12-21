import '@testing-library/jest-dom'
import { randomUUID } from 'node:crypto'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { catalogIconUrl } from '@/__tests__/fixtures/module-icon-url'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { useSite } from '@/app/context/SiteContext'
import { useOptionalPermissions } from '@/app/context/PermissionContext'
import { EmployeeWorkspace } from '@/app/employee/employee-workspace'
import { addEmployeeEarning, readEmployeeEarnings, readEmployeeAttendance, readEmployeePayroll, readEmployeeProfile } from '@/app/employee/actions'
import { createManualAttendance } from '@/app/attendance/manual-actions'
import { assignContract } from '@/app/payroll/actions'
import { changeEmployee, readBranches } from '@/app/hr/people-actions'
import { attachPdf, openDossier, openPersonalDetails, savePersonalDetails } from '@/app/hr/dossier/actions'
import { capabilitiesFromRole } from '@/lib/permissions/capabilities'
import { createClient } from '@/lib/supabase/client'

jest.mock('@/app/context/SiteContext', () => ({ useSite: jest.fn() }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: jest.fn() }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useScreenAccess: () => ({ isReady: true, isSiteAdmin: true, canAccessNavKey: () => true }) }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ sidebarWidth: 256 }) }))
jest.mock('@/app/components/navigation/NavigationLink', () => ({ NavigationLink: 'a' }))
jest.mock('@/app/employee/actions', () => ({ addEmployeeEarning: jest.fn(), readEmployeeEarnings: jest.fn(), readEmployeeAttendance: jest.fn(), readEmployeePayroll: jest.fn(), readEmployeeProfile: jest.fn() }))
jest.mock('@/app/attendance/manual-actions', () => ({ createManualAttendance: jest.fn() }))
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('@/app/hr/people-actions', () => ({ readBranches: jest.fn(async () => []), changeEmployee: jest.fn(), findManagers: jest.fn() }))
jest.mock('@/app/hr/dossier/actions', () => ({ openDossier: jest.fn(), attachPdf: jest.fn(), openPersonalDetails: jest.fn(), savePersonalDetails: jest.fn() }))
jest.mock('@/app/payroll/actions', () => ({ assignContract: jest.fn(), endContract: jest.fn(), saveCalendar: jest.fn() }))

const [site, actor, employee, manager] = [1,2,3,4].map(id => `00000000-0000-4000-8000-00000000000${id}`)
const scope = { site, actor }
const profile = { id: employee, display_name: 'Casey Lane', employee_number: 'EMP-003', manager_id: manager, manager_name: 'Direct Manager',
  employment_active: true, location_id: null, branch_name: 'North office', department: 'Sales', job_title: 'Associate', needs_reassignment: false }
const page = (id = employee) => <LocalizationProvider preferredLocale="en"><EmployeeWorkspace employee={id} /></LocalizationProvider>
const selectTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 })

beforeAll(() => { global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } })
beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(openDossier).mockReset()
  jest.mocked(attachPdf).mockReset()
  jest.mocked(useSite).mockReturnValue({ currentSite: { id: site }, requestScope: { siteId: site, actorId: actor } } as ReturnType<typeof useSite>)
  jest.mocked(useOptionalPermissions).mockReturnValue(null)
  jest.mocked(readBranches).mockResolvedValue([])
  jest.mocked(readEmployeeProfile).mockResolvedValue(profile)
  jest.mocked(readEmployeeEarnings).mockResolvedValue([])
  jest.mocked(readEmployeeAttendance).mockImplementation(async (_scope, _employee, offset) => offset === 0 ?
    Array.from({ length: 21 }, (_, id) => ({ id: String(id), action: 'in', timeZone: 'UTC', branch: 'Recent office', recordedAt: '2026-12-01T09:00:00Z' })) :
    [{ id: manager, action: 'out', timeZone: 'UTC', branch: 'Historic office', recordedAt: '2024-01-01T09:00:00Z' }])
  jest.mocked(readEmployeePayroll).mockResolvedValue({ calendar: { employer: 'Workspace', currency: 'USD', week_start: 1, zone: 'UTC', pay_lag: 2 },
    employees: [{ id: employee, name: profile.display_name, assignments: [] }] })
})
afterEach(() => localStorage.removeItem('currentSiteId'))

it('shows the Employee app icon with the shared fallback on the profile', async () => {
  render(page())
  const icon = await screen.findByRole('img', { name: 'Employee profile app icon' })
  expect(icon).toHaveAttribute('src', catalogIconUrl('employee'))
  fireEvent.error(icon)
  const fallback = screen.getByRole('img', { name: 'Employee profile app icon' })
  expect(fallback.querySelector('svg')).toBeInTheDocument()
})

it('edits the directory profile and loads scoped attendance only when requested', async () => {
  render(page())
  expect(await screen.findByRole('heading', { name: profile.display_name })).toBeVisible()
  expect(document.title).toBe(`${profile.display_name} | Employees`)
  expect(screen.queryByRole('link', { name: 'Employees' })).not.toBeInTheDocument()
  expect(screen.getByRole('complementary', { name: 'Details' })).toHaveTextContent('EMP-003')
  expect(screen.getByRole('link', { name: 'Direct Manager' })).toHaveAttribute('href', `/employee/${manager}`)
  expect(screen.queryByRole('tab', { name: 'Attendance' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Edit manager' }))
  expect(within(screen.getByRole('dialog')).getByLabelText('Manager search')).toBeVisible()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }))
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Updated Casey' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save directory fields' }))
  await waitFor(() => expect(changeEmployee).toHaveBeenCalledWith(scope, expect.objectContaining({ employee, name: 'Updated Casey' })))
  expect(await screen.findByText(/Request recorded/)).toBeVisible()
  expect(await screen.findAllByText('Recent office')).toHaveLength(10)
  const table = screen.getByRole('table')
  const pagination = screen.getByRole('navigation', { name: 'Page selection' })
  expect(table.querySelector('tfoot')).toContainElement(pagination)
  expect(screen.getByRole('tabpanel').querySelector('input[type="date"]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(await screen.findByText('Historic office')).toBeVisible()
  expect(readEmployeeAttendance).toHaveBeenLastCalledWith(scope, employee, 10)
  expect(screen.getByText('Page 2')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  selectTab('Private documents')
  selectTab('Profile')
  expect(await screen.findByText('Historic office')).toBeVisible()
  expect(screen.getByText('Page 2')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }))
  expect(await screen.findAllByText('Recent office')).toHaveLength(10)
  selectTab('Private documents')
  expect(screen.getByRole('button', { name: 'Open private documents' })).toBeVisible()
  expect(openDossier).not.toHaveBeenCalled()
})

it.each([
  ['de000003-0000-4000-8000-000000000002', 'Leo Mora', true],
  ['de000003-0000-4000-8000-000000000003', 'Inés Alba', false],
])('omits the employment status display but still gates attendance entry (%s)', (id, name, active) => {
  const siteId = 'demo-habituall'
  localStorage.setItem('currentSiteId', siteId)
  jest.mocked(useSite).mockReturnValue({ currentSite: { id: siteId } } as ReturnType<typeof useSite>)
  render(page(id))
  expect(screen.getByRole('heading', { name })).toBeVisible()
  expect(screen.queryByText('Active', { exact: true })).not.toBeInTheDocument()
  expect(screen.queryByText('Employment ended', { exact: true })).not.toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'Employment status' })).not.toBeInTheDocument()
  expect(!!screen.queryByRole('button', { name: 'Add record' })).toBe(active)
})

it('opens synthetic employee details without reading or writing live data', async () => {
  const id = 'demo-habituall'
  localStorage.setItem('currentSiteId', id)
  jest.mocked(useSite).mockReturnValue({ currentSite: { id } } as ReturnType<typeof useSite>)
  render(page('de000003-0000-4000-8000-000000000002'))
  expect(screen.getByRole('heading', { name: 'Leo Mora' })).toBeVisible()
  expect(screen.queryByText(/Read-only preview · Cowork Demo/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edit profile' })).not.toBeInTheDocument()
  expect(screen.getByRole('table')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByText('Page 2')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Show personal details' })).not.toBeInTheDocument()
  selectTab('Contract')
  expect(await screen.findByText('Standard hourly')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Publish contract terms' })).toBeDisabled()
  expect(readEmployeeProfile).not.toHaveBeenCalled()
  expect(readEmployeeAttendance).not.toHaveBeenCalled()
  expect(readEmployeePayroll).not.toHaveBeenCalled()
  expect(assignContract).not.toHaveBeenCalled()
  expect(createClient).not.toHaveBeenCalled()
  selectTab('Private documents')
  const documents = within(screen.getByRole('table', { name: 'Private documents' }))
  expect(documents.getByRole('columnheader', { name: 'Document label' })).toBeVisible()
  expect(documents.getByText('No documents attached.')).toBeVisible()
  expect(screen.getByText(/Use sample PDFs only/)).toBeVisible()
  expect(documents.queryByRole('link')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Attach a private PDF' })).toBeEnabled()
  expect(openDossier).not.toHaveBeenCalled()
  expect(attachPdf).not.toHaveBeenCalled()
})

it('adds a demo punch for the current employee from the table header without writing live data', async () => {
  const id = 'demo-habituall'
  localStorage.setItem('currentSiteId', id)
  jest.mocked(useSite).mockReturnValue({ currentSite: { id } } as ReturnType<typeof useSite>)
  render(page('de000003-0000-4000-8000-000000000002'))
  const title = screen.getByRole('heading', { name: 'Attendance' })
  const add = screen.getByRole('button', { name: 'Add record' })
  expect(title.parentElement).toContainElement(add)
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByText('Page 2')).toBeVisible()
  fireEvent.click(add)
  const dialog = within(screen.getByRole('dialog', { name: 'Add record' }))
  expect(dialog.getByLabelText('Employee')).toHaveValue('Leo Mora')
  expect(dialog.getByLabelText('Employee')).toHaveAttribute('readonly')
  const recent = new Date(Date.now() - 3 * 60_000)
  if (recent.getUTCMinutes() === 0) recent.setUTCMinutes(1)
  const recordedAt = recent.toISOString().slice(0, 16)
  fireEvent.change(dialog.getByLabelText('Date and time (UTC)'), { target: { value: recordedAt } })
  fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Missed scan' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Save record' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Page 1')).toBeVisible()
  selectTab('Contract')
  selectTab('Profile')
  expect(screen.getByRole('table').querySelector(`time[datetime="${recordedAt}:00.000Z"]`)).toBeVisible()
  expect(createManualAttendance).not.toHaveBeenCalled()
})

it('saves a live punch for the current employee and reloads the first page', async () => {
  Object.defineProperty(window.crypto, 'randomUUID', { configurable: true, value: randomUUID })
  const branch = { id: '00000000-0000-4000-8000-000000000005', name: 'Main office' }
  const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), or: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue({ data: [profile] }) }
  jest.mocked(createClient).mockReturnValue({ from: () => query } as unknown as ReturnType<typeof createClient>)
  jest.mocked(readBranches).mockResolvedValue([branch])
  jest.mocked(createManualAttendance).mockImplementation(async () => {
    jest.mocked(readEmployeeAttendance).mockResolvedValue([{ id: employee, action: 'in', branch: branch.name,
      recordedAt: '2024-11-06T09:15:00.000Z', timeZone: 'UTC' }])
    return { data: employee, error: null }
  })
  render(page())
  await screen.findAllByText('Recent office')
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await screen.findByText('Historic office')
  fireEvent.click(screen.getByRole('button', { name: 'Add record' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Add record' }))
  expect(await dialog.findByDisplayValue(profile.display_name)).toHaveAttribute('readonly')
  expect(query.eq).toHaveBeenCalledWith('id', employee)
  fireEvent.change(dialog.getByLabelText('Date and time (UTC)'), { target: { value: '2024-11-06T09:15' } })
  fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Missed scan' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Save record' }))
  expect(await screen.findByRole('cell', { name: branch.name })).toBeVisible()
  expect(screen.getByText('Page 1')).toBeVisible()
  expect(readEmployeeAttendance).toHaveBeenLastCalledWith(scope, employee, 0)
  expect(createManualAttendance).toHaveBeenCalledWith({ siteId: site, employeeId: employee, locationId: branch.id,
    action: 'in', recordedAt: '2024-11-06T09:15:00.000Z', reason: 'Missed scan', requestId: expect.any(String) })
})

it('adds a sample PDF locally, keeps it when switching tabs, and releases it when leaving', async () => {
  const id = 'demo-habituall'
  localStorage.setItem('currentSiteId', id)
  jest.mocked(useSite).mockReturnValue({ currentSite: { id } } as ReturnType<typeof useSite>)
  const restored = [Object.getOwnPropertyDescriptor(URL, 'createObjectURL'), Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')]
  const create = jest.fn(() => 'blob:sample-pdf'), revoke = jest.fn()
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke })
  const view = render(page('de000003-0000-4000-8000-000000000002'))
  const file = new File(['%PDF-1.4\nexample\n%%EOF'], 'sample.pdf', { type: 'application/pdf' })
  // JSDOM does not populate FormData files from a synthetic file-input change.
  const get = FormData.prototype.get
  const getSpy = jest.spyOn(FormData.prototype, 'get').mockImplementation(function (this: FormData, name) {
    return name === 'file' ? file : get.call(this, name)
  })
  try {
    selectTab('Private documents')
    fireEvent.click(screen.getByRole('button', { name: 'Attach a private PDF' }))
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Document label'), { target: { value: 'Sample agreement' } })
    fireEvent.change(dialog.getByLabelText(/PDF \(up to/), { target: { files: [file] } })
    fireEvent.submit(dialog.getByRole<HTMLButtonElement>('button', { name: 'Attach PDF' }).form!)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(create).toHaveBeenCalledWith(file)
    const link = () => screen.getByRole('link', { name: 'Download Sample agreement' })
    expect(link()).toHaveAttribute('href', 'blob:sample-pdf')
    expect(link()).toHaveAttribute('download', 'sample.pdf')
    selectTab('Profile')
    expect(screen.queryByRole('table', { name: 'Private documents' })).not.toBeInTheDocument()
    selectTab('Private documents')
    expect(link()).toBeVisible()
    expect(openDossier).not.toHaveBeenCalled()
    expect(attachPdf).not.toHaveBeenCalled()
    view.unmount()
    expect(revoke).toHaveBeenCalledWith('blob:sample-pdf')
  } finally {
    view.unmount()
    getSpy.mockRestore()
    for (const [index, name] of (['createObjectURL', 'revokeObjectURL'] as const).entries()) {
      const descriptor = restored[index]
      if (descriptor) Object.defineProperty(URL, name, descriptor)
      else Reflect.deleteProperty(URL, name)
    }
  }
})

it('opens and edits personal details only after an explicit request, then hides them', async () => {
  jest.mocked(openPersonalDetails).mockReset().mockResolvedValueOnce({ details: { email: 'casey@example.test', phone: '+1 202 555 0123' }, canEdit: true })
    .mockResolvedValueOnce({ details: { email: 'casey@example.test', phone: '+1 202 555 0100' }, canEdit: true })
  jest.mocked(savePersonalDetails).mockResolvedValueOnce(true)
  render(page())
  const open = await screen.findByRole('button', { name: 'Show personal details' })
  expect(openPersonalDetails).not.toHaveBeenCalled()
  fireEvent.click(open)
  expect(await screen.findByText('casey@example.test')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Edit personal details' }))
  fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '+1 202 555 0100' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save personal details' }))
  expect(await screen.findByText('+1 202 555 0100')).toBeVisible()
  expect(savePersonalDetails).toHaveBeenCalledWith({ ...scope, employee }, expect.objectContaining({ phone: '+1 202 555 0100' }))
  fireEvent.click(screen.getByRole('button', { name: 'Hide personal details' }))
  expect(screen.queryByText('casey@example.test')).not.toBeInTheDocument()
})

it('attaches a private PDF to this employee after an explicit dossier open', async () => {
  const dossier = { name: profile.display_name, capabilities: ['read_documents','write_documents'], fields: [], documents: [], events: [] }
  jest.mocked(openDossier).mockResolvedValueOnce(dossier).mockResolvedValueOnce({ ...dossier,
    documents: [{ id: manager, label: 'Signed agreement', kind: 'contract', from: '2026-12-01', until: null }] })
  jest.mocked(attachPdf).mockResolvedValueOnce(true)
  render(page())
  await screen.findByRole('heading', { name: profile.display_name })
  selectTab('Private documents')
  expect(openDossier).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Open private documents' }))
  const documents = within(await screen.findByRole('table', { name: 'Private documents' }))
  expect(documents.getByText('No documents attached.')).toBeVisible()
  fireEvent.click(await screen.findByRole('button', { name: 'Attach a private PDF' }))
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByLabelText('Document label'), { target: { value: 'Signed agreement' } })
  const file = new File(['%PDF-1.4\nexample\n%%EOF'], 'agreement.pdf', { type: 'application/pdf' })
  fireEvent.change(dialog.getByLabelText(/PDF \(up to/), { target: { files: [file] } })
  const submit = dialog.getByRole<HTMLButtonElement>('button', { name: 'Attach PDF' })
  expect(submit.form).not.toBeNull()
  // JSDOM does not populate FormData files from a synthetic file-input change.
  fireEvent.submit(submit.form!)
  const row = within(await documents.findByRole('row', { name: /Signed agreement/ }))
  expect(row.getByRole('cell', { name: 'Contract' })).toBeVisible()
  expect(row.getByRole('cell', { name: '2026-12-01' })).toBeVisible()
  expect(row.getByRole('link', { name: 'Download Signed agreement' })).toHaveAttribute('href', `/hr/dossier/${employee}/documents/${manager}?site=${site}`)
  expect(attachPdf).toHaveBeenCalledWith({ ...scope, employee }, expect.any(FormData))
  expect(jest.mocked(attachPdf).mock.calls[0][1].get('label')).toBe('Signed agreement')
})

it('does not expose upload to a reader without the document write capability', async () => {
  jest.mocked(openDossier).mockResolvedValueOnce({ name: profile.display_name, capabilities: ['read_documents'], fields: [], documents: [], events: [] })
  render(page())
  await screen.findByRole('heading', { name: profile.display_name })
  selectTab('Private documents')
  fireEvent.click(screen.getByRole('button', { name: 'Open private documents' }))
  expect(await screen.findByText(/do not have permission to add private documents/)).toBeVisible()
  expect(screen.getByRole('table', { name: 'Private documents' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Attach a private PDF' })).not.toBeInTheDocument()
})

it('allows attaching a document without granting access to the list', async () => {
  jest.mocked(openDossier).mockResolvedValueOnce({ name: profile.display_name, capabilities: ['write_documents'], fields: [], documents: [], events: [] })
  render(page())
  await screen.findByRole('heading', { name: profile.display_name })
  selectTab('Private documents')
  fireEvent.click(screen.getByRole('button', { name: 'Open private documents' }))
  expect(await screen.findByRole('button', { name: 'Attach a private PDF' })).toBeEnabled()
  expect(screen.queryByRole('table', { name: 'Private documents' })).not.toBeInTheDocument()
})

it('only loads terms for the workspace owner and publishes changes for the employee on this page', async () => {
  const view = render(page())
  await screen.findByRole('heading', { name: profile.display_name })
  selectTab('Contract')
  expect(screen.getByText(/Only the workspace owner/)).toBeVisible()
  expect(readEmployeePayroll).not.toHaveBeenCalled()
  expect(readEmployeeEarnings).not.toHaveBeenCalled()
  jest.mocked(useOptionalPermissions).mockReturnValue({ siteId: site, capabilities: capabilitiesFromRole('owner'), can: () => true, isViewOnly: false })
  view.rerender(page())
  await waitFor(() => expect(readEmployeePayroll).toHaveBeenCalledWith(scope, employee))
  expect(await screen.findByText('Casey Lane', { selector: 'strong' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Publish contract terms' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByLabelText('Contract source')).toHaveDisplayValue('Create a new contract')
  expect(dialog.getByLabelText('Rate unit')).toHaveValue('monthly')
  expect(dialog.getByLabelText('Pay frequency')).toHaveValue('semimonthly')
  fireEvent.click(dialog.getByLabelText('Track attendance'))
  for (const [label, value] of [
    [/Contract type/, 'Permanent'], [/First effective date/, '2026-12-01'], [/Contract rate/, '2500'],
    [/Pay frequency/, 'monthly'], [/Days from period end/, '3'], [/Publication reason/, 'New agreement'],
  ] as const) fireEvent.change(dialog.getByLabelText(label), { target: { value } })
  fireEvent.click(dialog.getByRole('button', { name: 'Publish contract terms' }))
  await waitFor(() => expect(assignContract).toHaveBeenCalledWith(scope, expect.objectContaining({
    employee, starts: '2026-12-01', rate: 2500, type: 'Permanent', basis: 'fixed', rate_unit: 'monthly',
    frequency: 'monthly', pay_lag: 3, attendance_required: true, multiplier: 1.5, withholding: 0, contribution: 0,
  })))
})

it('records a dated commission for the current employee and lists the saved amount', async () => {
  jest.mocked(useOptionalPermissions).mockReturnValue({siteId:site, capabilities:capabilitiesFromRole('owner'),can:()=>true,isViewOnly:false})
  Object.defineProperty(crypto,'randomUUID',{configurable:true,value:randomUUID})
  const row = {id:manager,kind:'commission' as const,day:'2026-04-30',description:'April sales',amount:123.45}
  jest.mocked(addEmployeeEarning).mockImplementation(async () => { jest.mocked(readEmployeeEarnings).mockResolvedValue([row]); return row.id })
  render(page()); await screen.findByRole('heading',{name:profile.display_name}); selectTab('Contract')
  fireEvent.click(await screen.findByRole('button',{name:'Add bonus or commission'}))
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByLabelText('Earning type'),{target:{value:'commission'}})
  fireEvent.change(dialog.getByLabelText('Date earned'),{target:{value:row.day}})
  fireEvent.change(dialog.getByLabelText('Description'),{target:{value:row.description}})
  fireEvent.change(dialog.getByLabelText('Amount (USD)'),{target:{value:'123.45'}})
  fireEvent.click(dialog.getByRole('button',{name:'Add bonus or commission'}))
  expect(await screen.findByRole('cell',{name:'April sales'})).toBeVisible()
  expect(addEmployeeEarning).toHaveBeenCalledWith(scope,employee,{kind:row.kind,day:row.day,description:row.description,amount:row.amount,request:expect.any(String)})
})

it('assigns a reusable template to the current employee without asking for its shared rules', async () => {
  const template = { id: randomUUID(), label: 'Hourly staff', basis: 'hourly', contract_type: 'Permanent',
    rate_unit: 'hourly', frequency: 'biweekly', pay_lag: 3, attendance_required: true,
    daily: null, weekly: null, daily_cap: null, weekly_cap: null, multiplier: 1.5, withholding_pct: 0, contribution_pct: 0 }
  const rpc = jest.fn(async (name: string) => ({ data: name === 'payroll_templates' ? [template] : randomUUID(), error: null }))
  jest.mocked(createClient).mockReturnValue({ rpc } as unknown as ReturnType<typeof createClient>)
  jest.mocked(useOptionalPermissions).mockReturnValue({ siteId: site, capabilities: capabilitiesFromRole('owner'), can: () => true, isViewOnly: false })
  render(page())
  await screen.findByRole('heading', { name: profile.display_name })
  selectTab('Contract')
  fireEvent.click(await screen.findByRole('button', { name: 'Publish contract terms' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(rpc).not.toHaveBeenCalled()
  const source = dialog.getByLabelText('Contract source')
  fireEvent.change(source, { target: { value: 'template' } })
  expect(await dialog.findByRole('option', { name: template.label })).toBeInTheDocument()
  expect(rpc).toHaveBeenCalledWith('payroll_templates', { p_site: site, p_offset: 0 })
  expect(dialog.queryByLabelText(/Overtime multiplier/)).not.toBeInTheDocument()
  expect(dialog.queryByLabelText('Employee')).not.toBeInTheDocument()
  fireEvent.change(dialog.getByLabelText('Template'), { target: { value: template.id } })
  expect(dialog.getByText(/Every 14 days/)).toHaveTextContent('Days after period end: 3')
  expect(dialog.getByText(/per hour/)).toBeVisible()
  expect(dialog.getByText('Attendance required for hourly pay')).toBeVisible()
  expect(dialog.queryByLabelText('Pay frequency')).not.toBeInTheDocument()
  for (const [label, value] of [[/First effective date/, '2026-12-01'], [/Contract rate/, '30'], [/Publication reason/, 'New agreement']] as const) {
    fireEvent.change(dialog.getByLabelText(label), { target: { value } })
  }
  fireEvent.click(dialog.getByRole('button', { name: 'Publish contract terms' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(rpc).toHaveBeenCalledWith('payroll_template_assign', {
    p_site: site, p_employee: employee, p_template: template.id, p_starts: '2026-12-01', p_ends: null, p_rate: 30, p_reason: 'New agreement',
  })
  expect(assignContract).not.toHaveBeenCalled()
  expect(readEmployeePayroll).toHaveBeenCalledTimes(2)
})