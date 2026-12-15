import '@testing-library/jest-dom'
import { render, fireEvent, screen, within } from '@testing-library/react'
import AttendancePage from '@/app/attendance/page'
import SettingsPage from '@/app/attendance/settings/page'
import TimesheetsPage from '@/app/attendance/timesheets/page'
import { getAttendanceDemo } from '@/app/attendance/demo/fixture'
import { createClient } from '@/lib/supabase/client'
import { listAttendancePunches } from '@/app/attendance/clock-actions'
import { listPendingAdjustments } from '@/app/attendance/timesheets/actions'
import { createManualAttendance } from '@/app/attendance/manual-actions'
import { TopBarPrimaryActionsSlot } from '@/app/components/navigation/topbar-primary-actions'
import en from '@/app/context/locales/screens/attendance-home-en.json'
import es from '@/app/context/locales/screens/attendance-home-es.json'
import { demoApprovedWeek } from '@/lib/demo-data/workforce'

let mockSite = 'demo-ecom-es-456'
let mockBlocked = ''
let mockAdmin = true
let mockLocale: 'en'|'es' = 'en'
let mockScope: { siteId:string; actorId:string } | null = null
jest.mock('@/app/context/SiteContext', () => ({useSite: () => ({currentSite:{id:mockSite}, requestScope:mockScope})}))
jest.mock('@/app/context/ScreenAccessContext', () => ({useScreenAccess: () => ({isReady:true, screenScopeStatus:'loading', isSiteAdmin:mockAdmin, canAccessNavKey:(key:string)=>key !== mockBlocked})}))
jest.mock('@/app/context/LocalizationContext', () => ({useLocalization: () => ({locale:mockLocale, t:(key:keyof typeof en, params:Record<string,string|number>={})=>
  Object.entries(params).reduce((text,[name,value])=>text.replace(`{{${name}}}`,String(value)),(mockLocale === 'es' ? es : en)[key] || key)})}))
jest.mock('@/app/hooks/use-mobile-view', () => ({ useIsMobile: () => false }))
jest.mock('next/navigation', () => ({useSearchParams:()=>new URLSearchParams(window.location.search)}))
jest.mock('@/app/components/ui/sticky-header',()=>({StickyHeader:({children}:{children:React.ReactNode})=><header>{children}</header>}))
jest.mock('@/app/components/navigation/NavigationLink',()=>({NavigationLink:({children,href}:React.ComponentProps<'a'>)=><a href={href}>{children}</a>}))
jest.mock('@/lib/supabase/client',()=>({createClient:jest.fn()}))
jest.mock('@/app/attendance/clock-actions',()=>({listAttendancePunches:jest.fn()}))
jest.mock('@/app/attendance/manual-actions',()=>({createManualAttendance:jest.fn()}))
jest.mock('@/app/attendance/timesheets/actions',()=>({listPendingAdjustments:jest.fn()}))
jest.mock('@/app/attendance/branch-sign',()=>({BranchSign:()=>{throw new Error('Demo sign mounted')}}))
jest.mock('@/app/attendance/live/display',()=>({LiveDisplay:()=>{throw new Error('Demo display mounted')}}))

beforeAll(() => { global.ResizeObserver = class { observe() {}; unobserve() {}; disconnect() {} } })
beforeEach(() => {
  mockSite = 'demo-ecom-es-456'; mockBlocked = ''; mockAdmin = false; mockScope = null; mockLocale = 'en'
  localStorage.setItem('currentSiteId', mockSite)
  window.history.replaceState(null, '', '/attendance')
})
afterEach(() => {
  localStorage.removeItem('currentSiteId')
  expect(createClient).not.toHaveBeenCalled()
  expect(listAttendancePunches).not.toHaveBeenCalled()
  expect(createManualAttendance).not.toHaveBeenCalled()
  expect(listPendingAdjustments).not.toHaveBeenCalled()
})

test.each(['demo-ecom-es-456','demo-saas-en-123','demo-habituall'])('ties approved evidence and punches to the selected workforce: %s', siteId => {
  const demo = getAttendanceDemo(siteId, new Date('2026-12-08T11:00:00Z'))!
  const { workforce, correction, punches } = demo
  workforce.employees.slice(0,2).forEach((employee, index) => {
    for (const period of ['closed','draft'] as const) {
      const days = demo[period].filter(row => row.employee.id === employee.id)
      expect(days.reduce((total, row) => total + row.approvedHours, 0)).toBe(period === 'draft' && index === 1 ? 32 : 40)
      for (const day of days) {
        expect(punches.filter(p => p.employee.id === employee.id && p.day === day.day)).toHaveLength(day.approvalId ? 2 : 1)
        expect(workforce.branches.some(branch => branch.id === day.employee.branchId)).toBe(true)
      }
    }
  })
  expect(demo.closed).toEqual(demoApprovedWeek(workforce, workforce.closedStart))
  expect(demo.draft).toEqual(demoApprovedWeek(workforce, workforce.draftStart))
  expect(correction.employee.id).toBe(workforce.employees[1].id)
  expect(correction.approvalId).toBeNull()
  expect(getAttendanceDemo('demo-unknown')).toBeNull()
})

test.each(['2026-12-07T00:00:00Z','2026-12-07T00:00:00.001Z','2026-12-07T08:00:00Z','2026-12-07T23:59:59Z'])('no future receipts, even at UTC day boundaries: %s', iso => {
  const now = new Date(iso)
  const demo = getAttendanceDemo(mockSite, now)!
  expect(demo.punches.every(punch => Date.parse(punch.instant) <= +now)).toBe(true)
  const todays = demo.punches.filter(punch => punch.day === demo.workforce.today)
  expect(todays).toContainEqual(expect.objectContaining({instant:demo.openShift.start,action:'in',employee:demo.openShift.employee}))
  expect(todays.every(punch => punch.instant.slice(0,10) === demo.workforce.today)).toBe(true)
})

function AttendanceWithTopBar() {
  return <><header aria-label="Workspace top bar"><TopBarPrimaryActionsSlot /></header><AttendancePage /></>
}

test.each([['records','Clock in'],['shifts','Clocked in'],['corrections','Missing clock-in · Pending review']])('renders the demo %s collection and puts creation in the top bar', async (view, label) => {
  window.history.replaceState(null, '', `/attendance?view=${view}`)
  render(<AttendanceWithTopBar />)
  expect(screen.queryByText(/Read-only demo\.|Demo workspace\./)).not.toBeInTheDocument()
  if (view === 'corrections') expect(screen.queryByRole('button', { name: 'Add record' })).not.toBeInTheDocument()
  else expect(await within(screen.getByRole('banner', { name: 'Workspace top bar' })).findByRole('button', { name: 'Add record' })).toBeEnabled()
  expect(within(screen.getByRole('main')).queryByRole('button', { name: 'Add record' })).not.toBeInTheDocument()
  const table = screen.getByRole('table')
  expect(within(table).getAllByText(label)[0]).toBeVisible()
  if (view === 'records') {
    fireEvent.click(screen.getByRole('button',{name:'Search records'}))
    fireEvent.change(screen.getByRole('textbox',{name:'Search records'}),{target:{value:'no matching person'}})
    expect(within(table).getByText(en['attendance.home.noMatches'])).toBeVisible()
  }
  expect(within(table).queryByRole('button')).not.toBeInTheDocument()
})

test('adds a temporary punch from the demo open shifts top bar without calling the backend', async () => {
  const matchMedia = jest.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
  try {
    mockSite = 'demo-habituall'
    localStorage.setItem('currentSiteId', mockSite)
    window.history.replaceState(null, '', '/attendance?view=shifts')
    const { workforce } = getAttendanceDemo(mockSite)!
    const view = render(<AttendanceWithTopBar />)
    fireEvent.click(await within(screen.getByRole('banner', { name: 'Workspace top bar' })).findByRole('button', { name: 'Add record' }))
    const modal = within(screen.getByRole('dialog', { name: 'Add record' }))
    expect(modal.getByText(/Nothing is saved to the database/)).toBeVisible()
    fireEvent.change(modal.getByLabelText('Employee'), { target: { value: workforce.employees[0].id } })
    fireEvent.change(modal.getByLabelText('Branch'), { target: { value: workforce.branches[0].id } })
    const yesterday = new Date(Date.parse(workforce.today) - 86400000).toISOString().slice(0, 10)
    fireEvent.change(modal.getByLabelText('Date and time (UTC)'), { target: { value: `${yesterday}T00:00` } })
    fireEvent.change(modal.getByLabelText('Reason'), { target: { value: 'Demo entry' } })
    fireEvent.click(modal.getByRole('button', { name: 'Save record' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window.location.search).toBe('')
    view.rerender(<AttendanceWithTopBar />)
    expect(screen.getByText(en['attendance.home.manualSource'])).toBeVisible()
    view.unmount()
    render(<AttendanceWithTopBar />)
    expect(screen.queryByText(en['attendance.home.manualSource'])).not.toBeInTheDocument()
  } finally { matchMedia.mockRestore() }
})

test('reviews both periods and employees locally without granting approval or export', () => {
  const demo = getAttendanceDemo(mockSite)!
  render(<TimesheetsPage />)
  expect(screen.getByText(/32 approved hours/)).toBeVisible()
  expect(screen.getByText(/Payroll is blocked/)).toBeVisible()
  fireEvent.change(screen.getByLabelText('Employee'),{target:{value:demo.workforce.employees[0].id}})
  expect(screen.getByText(/40 approved hours/)).toBeVisible()
  fireEvent.change(screen.getByLabelText('Pay week'),{target:{value:'closed'}})
  expect(screen.queryByText(/Payroll is blocked/)).not.toBeInTheDocument()
  expect(screen.getByText(demo.workforce.closedStart)).toBeVisible()
  expect(screen.queryByRole('button', {name:/approve|export|download/i})).not.toBeInTheDocument()
})

test('switching workspaces clears selections and evidence from the previous roster', () => {
  const previous = getAttendanceDemo(mockSite)!.workforce
  const page = render(<TimesheetsPage />)
  fireEvent.change(screen.getByLabelText('Employee'), {target:{value:previous.employees[0].id}})
  mockSite = 'demo-habituall'
  localStorage.setItem('currentSiteId', mockSite)
  page.rerender(<TimesheetsPage />)
  expect(screen.getByLabelText('Employee')).toHaveValue(getAttendanceDemo(mockSite)!.correction.employee.id)
  expect(screen.queryByText(previous.employees[1].name)).not.toBeInTheDocument()
  expect(screen.getByText(/32 approved hours/)).toBeVisible()
})

test('settings has named branches but no actionable sign or activation', () => {
  const { container } = render(<SettingsPage />)
  expect(container.firstElementChild).toHaveClass('bg-background')
  expect(container.firstElementChild).not.toHaveClass('bg-card')
  expect(screen.queryByText('Read-only demo.')).not.toBeInTheDocument()
  expect(screen.getByText(getAttendanceDemo(mockSite)!.workforce.branches[0].name)).toBeVisible()
  expect(screen.getByText(/unavailable in demo workspaces/)).toBeVisible()
  const index = screen.getByRole('navigation', {name:'onThisPage'})
  const target = document.getElementById('attendance-clock-access')!
  expect(target).toHaveClass('bg-card')
  target.scrollIntoView = jest.fn()
  fireEvent.click(within(index).getByRole('button', {name:'Employee clock access'}))
  expect(target.scrollIntoView).toHaveBeenCalled()
  expect(screen.getAllByRole('button').filter(button => !index.contains(button)))
    .toEqual([screen.getByRole('button', {name:'onThisPage'})])
  for (const role of ['img','link','textbox']) expect(screen.queryByRole(role)).not.toBeInTheDocument()
})

test.each([AttendancePage, TimesheetsPage, SettingsPage])('rejects unknown, mismatched or inactive demos, blocked screens and mixed live scope', Page => {
  const expectNoDemoContent = () => {
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Attendance settings' })).not.toBeInTheDocument()
  }
  mockSite = 'demo-unknown'
  localStorage.setItem('currentSiteId', mockSite)
  const view = render(<Page />)
  expectNoDemoContent()
  mockSite = 'demo-habituall'; mockBlocked = Page === SettingsPage ? 'attendanceSettings' : 'attendance'
  localStorage.setItem('currentSiteId', mockSite)
  view.rerender(<Page />)
  expectNoDemoContent()
  mockBlocked = ''; mockAdmin = true
  localStorage.setItem('currentSiteId', 'demo-saas-en-123')
  view.rerender(<Page />)
  expectNoDemoContent()
  localStorage.removeItem('currentSiteId')
  view.rerender(<Page />)
  expectNoDemoContent()
  localStorage.setItem('currentSiteId', 'demo-habituall')
  mockSite = 'live-site'; mockScope = {siteId:mockSite,actorId:'admin'}
  view.rerender(<Page />)
  expectNoDemoContent()
})

test('Spanish week review interpolates the employee, date and hours', () => {
  mockLocale = 'es'
  const {correction} = getAttendanceDemo(mockSite)!
  render(<TimesheetsPage />)
  expect(screen.queryByText('Demo de solo lectura.')).not.toBeInTheDocument()
  expect(screen.getByText(/32 horas aprobadas/)).toBeVisible()
  expect(screen.getByText(/La nómina está bloqueada/)).toHaveTextContent(`${correction.employee.name} del ${correction.day}`)
})