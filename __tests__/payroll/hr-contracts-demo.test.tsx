import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { TopBarPrimaryActionsSlot } from '@/app/components/navigation/topbar-primary-actions'
import { useSite } from '@/app/context/SiteContext'
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import { useOptionalPermissions } from '@/app/context/PermissionContext'
import { useIsMobile } from '@/app/hooks/use-mobile-view'
import ContractsPage from '@/app/hr/contracts/page'
import { ContractView } from '@/app/hr/contracts/view'
import { createContract, listContracts, readContract } from '@/app/hr/contracts/actions'
import { findManagers } from '@/app/hr/people-actions'
import { demoContracts } from '@/app/hr/contracts/demo'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { capabilitiesFromRole } from '@/lib/permissions/capabilities'

jest.mock('next/navigation', () => ({ useRouter: jest.fn() }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: jest.fn() }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: jest.fn() }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: jest.fn() }))
jest.mock('@/app/hooks/use-mobile-view', () => ({ useIsMobile: jest.fn() }))
jest.mock('@/app/components/ui/sticky-header', () => ({ StickyHeader: ({ children }: React.PropsWithChildren) => <header>{children}</header> }))
jest.mock('@/app/hr/contracts/actions', () => ({ createContract: jest.fn(), listContracts: jest.fn(), readContract: jest.fn() }))
jest.mock('@/app/hr/people-actions', () => ({ findManagers: jest.fn() }))

const demoSites = ['demo-saas-en-123', 'demo-ecom-es-456', 'demo-habituall']

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(useOptionalScreenAccess).mockReturnValue({
    blockedScreens: [], isReady: false, isSiteAdmin: false, canAccessNavKey: () => false,
    screenScopeStatus: 'loading', legacyListAllowed: false, legacyWorkspaceListsAllowed: false, retryScreenScope: jest.fn(),
  })
  jest.mocked(useOptionalPermissions).mockReturnValue({
    siteId: null, capabilities: null, capabilitiesPending: true, can: () => false, isViewOnly: false,
  })
})

afterEach(() => {
  localStorage.removeItem('currentSiteId')
})

it.each(demoSites)('supplies dated, non-overlapping fixtures in %s', site => {
  const demo = getWorkforceDemo(site, new Date('2026-12-27T12:00:00Z'))!
  const rows = demoContracts(demo)
  expect(rows.map(row => row.status)).toEqual(['upcoming', 'active', 'active', 'expired'])
  expect(new Set(rows.map(row => row.id)).size).toBe(rows.length)
  for (const row of rows) {
    expect(demo.employees.some(employee => employee.id === row.employee_id)).toBe(true)
    expect(row.revisable).toBe(false)
    expect(row.status).toBe(row.starts > demo.today ? 'upcoming' : row.ends < demo.today ? 'expired' : 'active')
    if (row.status === 'active') {
      expect(row.starts <= demo.closedStart).toBe(true)
      expect(row.ends >= demo.draftEnd).toBe(true)
      expect(row.rate).toBe(25)
    }
    expect(rows.some(other => other.id !== row.id && other.employee_id === row.employee_id &&
      other.starts <= row.ends && other.ends >= row.starts)).toBe(false)
  }
})

it.each([false, true])('shows status tabs in the sticky header and opens read-only demo details (mobile: %s)', mobile => {
  const site = demoSites[0]
  const push = jest.fn()
  localStorage.setItem('currentSiteId', site)
  jest.mocked(useRouter).mockReturnValue({ push } as unknown as ReturnType<typeof useRouter>)
  jest.mocked(useSite).mockReturnValue({ currentSite: { id: site }, isLoading: false } as ReturnType<typeof useSite>)
  jest.mocked(useIsMobile).mockReturnValue(mobile)
  const draw = (child: React.ReactNode) => <LocalizationProvider preferredLocale="en">
    <header aria-label="Workspace"><TopBarPrimaryActionsSlot /></header>{child}
  </LocalizationProvider>
  const { rerender } = render(draw(<ContractsPage />))
  const tabs = within(screen.getByRole('banner', { name: '' })).getByRole('tablist', { name: 'Status' })
  expect(within(tabs).getByRole('tab', { name: 'All statuses' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getAllByRole('button', { name: /View contract/ })).toHaveLength(4)
  fireEvent.mouseDown(within(tabs).getByRole('tab', { name: 'Active' }), { button: 0 })
  expect(screen.getAllByRole('button', { name: /View contract/ })).toHaveLength(2)
  fireEvent.mouseDown(within(tabs).getByRole('tab', { name: 'Upcoming' }), { button: 0 })
  expect(screen.getByText('Permanent hourly')).toBeVisible()
  fireEvent.mouseDown(within(tabs).getByRole('tab', { name: 'Ended' }), { button: 0 })
  expect(screen.getByText('Fixed-term hourly')).toBeVisible()
  expect(screen.getByText('Weekly')).toBeVisible()
  expect(screen.getByText('per hour')).toBeVisible()
  expect(screen.getByText('Attendance required for hourly pay')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'New contract' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /View contract/ }))
  const url = push.mock.lastCall?.[0] as string
  expect(url).toMatch(/^\/hr\/contracts\/demo-contract-.*-expired$/)
  rerender(draw(<ContractView id={url.split('/').at(-1)!} />))
  expect(screen.getByText('Demo initial fixed-term assignment')).toBeVisible()
  expect(screen.getByText('Pay frequency')).toBeVisible()
  expect(screen.getByText('Weekly')).toBeVisible()
  expect(screen.getByText('Days from period end to payday')).toBeVisible()
  expect(screen.getByText('Attendance required for hourly pay')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Edit contract' })).not.toBeInTheDocument()
  expect(listContracts).not.toHaveBeenCalled()
  expect(readContract).not.toHaveBeenCalled()
})

it('opens the create modal from the real topbar slot, restores focus on cancel, and opens the saved contract', async () => {
  const site = '00000000-0000-4000-8000-000000000001'
  const actor = '00000000-0000-4000-8000-000000000002'
  const employee = '00000000-0000-4000-8000-000000000003'
  const id = '00000000-0000-4000-8000-000000000004'
  const push = jest.fn()
  jest.mocked(useRouter).mockReturnValue({ push } as unknown as ReturnType<typeof useRouter>)
  jest.mocked(useSite).mockReturnValue({ currentSite: { id: site }, isLoading: false,
    requestScope: { siteId: site, actorId: actor } } as ReturnType<typeof useSite>)
  jest.mocked(useOptionalScreenAccess).mockReturnValue({
    blockedScreens: [], isReady: true, isSiteAdmin: true, canAccessNavKey: () => true,
    screenScopeStatus: 'ready', legacyListAllowed: false, legacyWorkspaceListsAllowed: false, retryScreenScope: jest.fn(),
  })
  jest.mocked(useOptionalPermissions).mockReturnValue({
    siteId: site, capabilities: capabilitiesFromRole('owner'), can: () => true, isViewOnly: false,
  })
  jest.mocked(listContracts).mockResolvedValue({ currency: 'USD', rows: [], count: 0 })
  jest.mocked(findManagers).mockResolvedValue([{ id: employee, display_name: 'Jamie Example', employee_number: 'EMP-001' }])
  jest.mocked(createContract).mockResolvedValue(id)
  render(<LocalizationProvider preferredLocale="en">
    <header aria-label="Workspace"><TopBarPrimaryActionsSlot /></header><ContractsPage />
  </LocalizationProvider>)

  const trigger = await within(screen.getByRole('banner', { name: 'Workspace' })).findByRole('button', { name: 'New contract' })
  expect(within(screen.getByRole('banner', { name: '' })).queryByRole('button', { name: 'New contract' })).not.toBeInTheDocument()
  fireEvent.click(trigger)
  fireEvent.click(within(screen.getByRole('dialog', { name: 'New contract' })).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(trigger).toHaveFocus())
  fireEvent.click(trigger)
  const dialog = within(screen.getByRole('dialog', { name: 'New contract' }))
  fireEvent.change(dialog.getByLabelText('Employee'), { target: { value: 'Jamie' } })
  fireEvent.click(await screen.findByText('Jamie Example'))
  expect(dialog.queryByLabelText(/Overtime multiplier/)).toBeNull()
  for (const [label, value] of [
    [/Contract type/, 'Permanent'], [/First effective date/, '2026-12-10'], [/Contract rate/, '25'],
    [/Publication reason/, 'Approved hire'],
  ] as const) fireEvent.change(dialog.getByLabelText(label), { target: { value } })
  fireEvent.click(dialog.getByRole('button', { name: 'New contract' }))
  await waitFor(() => expect(push).toHaveBeenCalledWith(`/hr/contracts/${id}`))
  expect(createContract).toHaveBeenCalledWith({ site, actor }, employee, expect.objectContaining({
    rate: 25, type: 'Permanent', basis: 'fixed', rate_unit: 'monthly', frequency: 'semimonthly', pay_lag: 0, attendance_required: false,
    withholding: 0, contribution: 0, multiplier: 1.5,
  }))
  expect(screen.queryByRole('dialog', { name: 'New contract' })).not.toBeInTheDocument()
})