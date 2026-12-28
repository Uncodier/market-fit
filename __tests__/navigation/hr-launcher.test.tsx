import { fireEvent, render, screen, within } from '@testing-library/react'
import NavigationPage from '@/app/navigation/page'
import { screenMessages } from '@/app/context/locales/screens'
import { navigateOrAssign } from '@/lib/navigation/stale-router'

const mockCanAccessNavKey = jest.fn<boolean, [string]>()

jest.mock('@/lib/navigation/stale-router', () => ({ navigateOrAssign: jest.fn() }))
jest.mock('@/app/context/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key: string) => screenMessages.en[key] ?? key }),
}))
jest.mock('@/app/context/ScreenAccessContext', () => ({
  useOptionalScreenAccess: () => ({ canAccessNavKey: mockCanAccessNavKey }),
}))
jest.mock('@/app/components/navigation/use-sidebar-nav-keys', () => ({ useSidebarNavKeys: () => new Set() }))

const destinations = [
  ['payroll', 'Payroll', '/payroll'],
  ['organizationChart', 'Employees', '/organization-chart'],
  ['recruitment', 'Recruitment', '/hr/recruitment'],
  ['hrJobs', 'Jobs', '/hr/jobs'],
  ['hrApplications', 'Applications', '/hr/applications'],
  ['hrCandidates', 'Candidates', '/hr/candidates'],
  ['hrInterviews', 'Interviews', '/hr/interviews'],
  ['hrOffers', 'Offers', '/hr/offers'],
  ['contracts', 'Contracts', '/hr/contracts'],
  ['attendance', 'Attendance', '/attendance'],
]

beforeEach(() => {
  mockCanAccessNavKey.mockReset().mockReturnValue(true)
  jest.mocked(navigateOrAssign).mockClear()
})

test.each([false, true])('groups workforce tiles only under HR (overlay=%s)', isOverlay => {
  render(<NavigationPage isOverlay={isOverlay} />)
  const hr = screen.getByRole('heading', { name: 'HR' }).parentElement!.parentElement!

  for (const [, name, href] of destinations) {
    const tile = within(hr).getByRole('button', { name: new RegExp(`^${name} app icon ${name}$`) })
    expect(hr).toContainElement(tile)
    fireEvent.click(tile)
    expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), href)
  }
  expect(within(hr).getAllByRole('button')).toHaveLength(destinations.length)
})

test('hides HR tiles and the section when those screens are blocked', () => {
  mockCanAccessNavKey.mockImplementation(key => !destinations.some(([id]) => id === key))
  render(<NavigationPage />)

  expect(screen.queryByRole('heading', { name: 'HR' })).not.toBeInTheDocument()
  for (const [key] of destinations) {
    expect(document.getElementById(`tour-app-${key}`)).not.toBeInTheDocument()
  }
})