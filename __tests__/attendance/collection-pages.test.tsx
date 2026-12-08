import '@testing-library/jest-dom'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import type { ReactNode } from 'react'
import AttendancePage from '@/app/attendance/page'
import { redirect, useSearchParams } from 'next/navigation'
import ShiftsPage from '@/app/attendance/open-shifts/page'
import CorrectionsPage from '@/app/attendance/corrections/page'
import SettingsPage from '@/app/attendance/settings/page'
import TimesheetsPage from '@/app/attendance/timesheets/page'
import LoadingAttendance from '@/app/attendance/loading'
import LoadingSettings from '@/app/attendance/settings/loading'
import LoadingTimesheets from '@/app/attendance/timesheets/loading'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { createClient } from '@/lib/supabase/client'
import en from '@/app/context/locales/screens/attendance-home-en.json'

jest.mock('next/navigation', () => ({...jest.requireActual('next/navigation'), useRouter:()=>({}), useSearchParams:jest.fn(), redirect:jest.fn()}))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ locale: 'en', t: (key: keyof typeof en) => en[key] ?? key }) }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' }, requestScope: { siteId: 'site', actorId: 'actor' } }) }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useScreenAccess: jest.fn() }))
jest.mock('@/app/components/ui/sticky-header', () => ({ StickyHeader: ({ children }: { children: ReactNode }) => <header>{children}</header> }))
jest.mock('@/app/hooks/use-mobile-view', () => ({ useIsMobile: () => false }))
jest.mock('@/app/attendance/clock-actions', () => ({ listAttendancePunches: jest.fn().mockResolvedValue({ data: [], error: null }) }))
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('@/app/attendance/branch-sign', () => ({ BranchSign: ({name}:{name:string}) => `Branch sign: ${name}` }))
jest.mock('@/app/attendance/live/display', () => ({ LiveDisplay: ({branchName}:{branchName:string}) => `Live display: ${branchName}` }))
jest.mock('@/app/attendance/policies/workforce-policies', () => ({ WorkforcePolicies: ({locationId}:{locationId:string|null}) => `Workforce policies: ${locationId ?? 'default'}` }))
jest.mock('@/app/attendance/admin-corrections', () => ({ AdminCorrections: () => 'Correction queue' }))

beforeAll(() => { global.ResizeObserver = class { observe() {}; unobserve() {}; disconnect() {} } })

test.each([LoadingAttendance, LoadingSettings, LoadingTimesheets])('route fallback exposes one named, noninteractive loading status', Loading => {
  render(<Loading />)
  expect(screen.getByRole('status')).toHaveAccessibleName()
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(createClient).not.toHaveBeenCalled()
})

test.each([AttendancePage, SettingsPage, TimesheetsPage])('access loading, unavailable, and denied remain distinct without mounting private reads', Page => {
  const access = { isReady:false, isSiteAdmin:false, blockedScreens:[], canAccessNavKey:()=>false,
    legacyListAllowed:false, legacyWorkspaceListsAllowed:false, retryScreenScope:jest.fn() }
  jest.mocked(useScreenAccess).mockReturnValue({...access,screenScopeStatus:'loading'})
  const { rerender } = render(<Page />)
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy','true')
  jest.mocked(useScreenAccess).mockReturnValue({...access,screenScopeStatus:'unavailable'})
  rerender(<Page />)
  expect(screen.getByRole('alert')).toHaveTextContent(en['attendance.home.accessError'])
  fireEvent.click(within(screen.getByRole('alert')).getByRole('button'))
  expect(access.retryScreenScope).toHaveBeenCalledTimes(1)
  jest.mocked(useScreenAccess).mockReturnValue({...access,screenScopeStatus:'denied'})
  rerender(<Page />)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByText(Page === TimesheetsPage ? 'attendance.timesheets.denied' : en['attendance.home.access'])).toBeVisible()
  expect(createClient).not.toHaveBeenCalled()
})
function draw(Page: typeof AttendancePage, admin = true, blocked = '', rows:{id:string;name:string}[] = []) {
  jest.mocked(useScreenAccess).mockReturnValue({ isReady: true, isSiteAdmin: admin, canAccessNavKey: key => key !== blocked,
    blockedScreens: [], screenScopeStatus: 'ready', legacyListAllowed: false, legacyWorkspaceListsAllowed: false, retryScreenScope: jest.fn() })
  const locations = { select: () => locations, eq: () => locations, order: () => locations, limit: () => ({ data: rows }) }
  jest.mocked(createClient).mockReturnValue({ from: () => locations, rpc: () => ({ data: [] }) } as unknown as ReturnType<typeof createClient>)
  return render(<SWRConfig value={{ provider: () => new Map() }}><Page /></SWRConfig>)
}
afterEach(() => jest.clearAllMocks())

const collections = [
  ['records', en['attendance.home.noRecords']],
  ['shifts', en['attendance.home.noShifts']],
  ['corrections', 'Correction queue'],
] as const
beforeEach(() => {
  window.history.replaceState(null, '', '/attendance')
  jest.mocked(useSearchParams).mockImplementation(()=>new URLSearchParams(window.location.search) as ReturnType<typeof useSearchParams>)
})

test.each(collections)('opens %s directly within Attendance, without mounting the other collections', async (view, content) => {
  window.history.replaceState(null, '', '/attendance?view='+view)
  draw(AttendancePage)
  expect(await screen.findByText(content)).toBeVisible()
  expect(screen.getByRole('tab', {name:en[`attendance.home.${view}`]})).toHaveAttribute('aria-selected','true')
  for (const [,other] of collections) if (other !== content) expect(screen.queryByText(other)).not.toBeInTheDocument()
  expect(screen.queryByRole('tab',{name:'Settings'})).not.toBeInTheDocument()
})

test('switches tabs without dropping unrelated URL parameters, and keeps settings a page link', async () => {
  window.history.replaceState(null, '', '/attendance?artifact=true')
  const {rerender} = draw(AttendancePage)
  await screen.findByText(en['attendance.home.noRecords'])
  fireEvent.mouseDown(screen.getByRole('tab', {name:en['attendance.home.corrections']}), {button:0})
  expect(window.location.search).toBe('?artifact=true&view=corrections')
  rerender(<SWRConfig value={{provider:()=>new Map()}}><AttendancePage /></SWRConfig>)
  expect(await screen.findByText('Correction queue')).toBeVisible()
  fireEvent.keyDown(screen.getByRole('button', {name:en['attendance.home.related']}), {key:'Enter'})
  expect(await screen.findByRole('menuitem',{name:'Settings'})).toHaveAttribute('href', expect.stringContaining('/attendance/settings'))
})

test('settings mounts policies but no tabs or operational collections', async () => {
  draw(SettingsPage)
  expect(await screen.findByText('Workforce policies: default')).toBeVisible()
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(screen.queryByText('Correction queue')).not.toBeInTheDocument()
})

test.each([AttendancePage, SettingsPage])('blocked or unauthorized pages do not start data reads', Page => {
  const view = draw(Page, true, 'attendance')
  expect(screen.getByText(en['attendance.home.access'])).toBeVisible(); view.unmount()
  draw(Page, false)
  expect(screen.getByText(en['attendance.home.access'])).toBeVisible()
  expect(createClient).not.toHaveBeenCalled()
})

test('old collection links redirect directly to the matching view', async () => {
  await ShiftsPage({params:Promise.resolve({}),searchParams:Promise.resolve({})})
  expect(redirect).toHaveBeenCalledWith('/attendance?view=shifts')
  await CorrectionsPage({params:Promise.resolve({}),searchParams:Promise.resolve({artifact:'true'})})
  expect(redirect).toHaveBeenCalledWith('/attendance?view=corrections&artifact=true')
})


test('switches the printed and rotating displays together without changing the policy being edited', async () => {
  const north={id:'00000000-0000-4000-8000-000000000001',name:'North'}, south={id:'00000000-0000-4000-8000-000000000002',name:'South'}
  draw(SettingsPage,true,'',[north,south])
  expect(await screen.findByText('Branch sign: North')).toBeVisible()
  expect(screen.getByText('Live display: North')).toBeVisible()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'South'}),{button:0})
  expect(screen.getByText('Branch sign: South')).toBeVisible()
  expect(screen.getByText('Live display: South')).toBeVisible()
  expect(screen.queryByText('Branch sign: North')).not.toBeInTheDocument()
  expect(screen.getByText('Workforce policies: default')).toBeVisible()
  const policyCard = screen.getByRole('region', {name:'attendance.settings.policy.title'})
  fireEvent.change(within(policyCard).getByRole('combobox', {name:/attendance.settings.kiosk.policyScope/}),{target:{value:north.id}})
  expect(screen.getByText('Workforce policies: '+north.id)).toBeVisible()
  expect(screen.getByText('Branch sign: South')).toBeVisible()
})
