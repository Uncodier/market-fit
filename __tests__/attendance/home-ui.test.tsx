import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { SWRConfig } from 'swr'
import type { ReactNode } from 'react'
import { PunchTable } from '@/app/attendance/components/punch-table'
import { OpenShifts } from '@/app/attendance/open-shifts'
import { listAttendancePunches } from '@/app/attendance/clock-actions'
import { createClient } from '@/lib/supabase/client'
import en from '@/app/context/locales/screens/attendance-home-en.json'
import es from '@/app/context/locales/screens/attendance-home-es.json'
import { useIsMobile } from '@/app/hooks/use-mobile-view'
import { requestAdminAttendanceCorrection } from '@/app/attendance/correction-queue-actions'

jest.mock('@/app/hooks/use-mobile-view',()=>({useIsMobile:jest.fn()}))
jest.mock('@/app/attendance/clock-actions', () => ({ listAttendancePunches: jest.fn() }))
jest.mock('@/app/attendance/correction-queue-actions', () => ({ requestAdminAttendanceCorrection: jest.fn() }))
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ locale: 'en', t: (key: keyof typeof en) => en[key] ?? key }) }))

const scope = { actorId: 'admin', siteId: 'site', location: 'branch', day: '2026-06-15', query: '' }
function draw(component: ReactNode) {
  const cache = new Map()
  return render(component, { wrapper: ({ children }) => <SWRConfig value={{ provider: () => cache, shouldRetryOnError: false }}>{children}</SWRConfig> })
}
afterEach(() => jest.resetAllMocks())

test.each([false,true])('resolves scoped employee identities and searches without reloading (mobile=%s)', async mobile => {
  jest.mocked(useIsMobile).mockReturnValue(mobile)
  const eq = jest.fn()
  jest.mocked(createClient).mockReturnValue({ from: (table: string) => ({ select: () => ({ eq: (key: string, value: string) => {
    eq(key, value)
    return { in: () => ({ data: table === 'locations' ? [{ id: 'branch', label: 'North Office' }] : [{ id: 'employee-id', label: 'Sam Lee', employee_number: 'EMP-24' }] }) }
  } }) }) } as unknown as ReturnType<typeof createClient>)
  jest.mocked(listAttendancePunches).mockResolvedValue({ data: [{ id: 'punch', siteId: scope.siteId, employeeId: 'employee-id', locationId: 'branch',
    action: 'in', recordedAt: '2026-06-15T08:00:00Z', timeZone: 'UTC', status: 'confirmed', version: 1 }], error: null })
  const view = draw(<PunchTable {...scope} />)
  expect(screen.queryByText(en['attendance.home.noRecords'])).not.toBeInTheDocument()
  expect(await screen.findByText('Sam Lee')).toBeVisible()
  expect(screen.getAllByRole('columnheader')).toHaveLength(mobile ? 2 : 6)
  expect(screen.getByRole('button', { name: 'Create correction' })).toBeVisible()
  expect(screen.getByText('North Office')).toBeVisible()
  view.rerender(<PunchTable {...scope} query="emp-24" />)
  expect(screen.getByText('EMP-24')).toBeVisible()
  expect(screen.queryByText('employee-id')).not.toBeInTheDocument()
  expect(eq).toHaveBeenCalledWith('site_id', scope.siteId)
  expect(listAttendancePunches).toHaveBeenCalledWith({ siteId: 'site', locationId: 'branch', from: '2026-06-15T00:00:00.000Z', to: '2026-06-16T00:00:00.000Z' })
  view.rerender(<PunchTable {...scope} query="missing" />)
  expect(screen.getByText(en['attendance.home.noMatches'])).toBeVisible()
  expect(listAttendancePunches).toHaveBeenCalledTimes(1)
})

test('a cleared date prompts for a date rather than claiming there are no records', () => {
  draw(<PunchTable {...scope} day="" />)
  expect(screen.getByText(en['attendance.home.chooseDay'])).toBeVisible()
  expect(listAttendancePunches).not.toHaveBeenCalled()
})

test('requests a correction from the open shift row using the original punch ID', async () => {
  jest.mocked(window.matchMedia).mockReturnValue({ matches: true } as MediaQueryList)
  Object.defineProperty(window.crypto, 'randomUUID', { configurable: true, value: randomUUID })
  const punchId = '00000000-0000-4000-8000-000000000005'
  const row = { employee_id: '00000000-0000-4000-8000-000000000004', display_name: 'Sam Lee', branch_name: 'North Office',
    opened_at: '2024-11-06T09:00:00Z', time_zone: 'UTC', punch_id: punchId }
  const rpc = jest.fn().mockResolvedValue({ data: [row], error: null })
  jest.mocked(createClient).mockReturnValue({ rpc } as unknown as ReturnType<typeof createClient>)
  jest.mocked(requestAdminAttendanceCorrection).mockResolvedValue({ data: { id: punchId, siteId: scope.siteId, employeeId: row.employee_id,
    locationId: scope.location, punchId, action: 'in', originalAt: row.opened_at, proposedAt: '2024-11-06T09:30:00Z', reason: 'Wrong time',
    requestedAt: '2024-11-07T00:00:00Z', status: 'pending', reviewReason: null, reviewedAt: null }, error: null })
  draw(<OpenShifts {...scope} locationId="branch" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Create correction' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Create correction · Sam Lee' }))
  expect(dialog.getByText(/North Office/)).toBeVisible()
  fireEvent.change(dialog.getByLabelText('Corrected date and time (UTC)'), { target: { value: '2024-11-06T09:30' } })
  fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Wrong time' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Send for review' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByRole('status')).toHaveTextContent('Sent for review')
  expect(requestAdminAttendanceCorrection).toHaveBeenCalledWith({ siteId: scope.siteId, punchId, proposedAt: '2024-11-06T09:30:00.000Z',
    reason: 'Wrong time', requestId: expect.any(String) })
})

test.each([false, true])('open shifts never flash empty or pagination before the RPC resolves (error=%s)', async error => {
  const rpc = jest.fn().mockResolvedValue({ data: error ? null : [], error })
  jest.mocked(createClient).mockReturnValue({ rpc } as unknown as ReturnType<typeof createClient>)
  draw(<OpenShifts {...scope} locationId="branch" />)
  expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByText(en['attendance.home.noShifts'])).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(await screen.findByText(en[error ? 'attendance.home.shiftsError' : 'attendance.home.noShifts'])).toBeVisible()
  if (error) expect(screen.getByRole('button',{name:'common.retry'})).toBeVisible()
  else expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(rpc).toHaveBeenCalledWith('attendance_open_shifts', { p_site: 'site', p_location: 'branch', p_offset: 0 })
})

test('Spanish covers the same Attendance home messages as English', () => {
  expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort())
})
