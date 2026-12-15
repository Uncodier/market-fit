import { act, renderHook } from '@testing-library/react'
import { useRobotsController } from '@/app/robots/use-robots-controller'

let mockMode = 'agent'
const mockInstances = [
  { id: 'a', site_id: 'site', name: 'Agent' },
  { id: 'archived', site_id: 'site', name: 'Archived', is_archived: true },
]
const mockGetAllInstances = jest.fn(() => mockInstances)
const mockSetMode = jest.fn()
const mockRefreshRobots = jest.fn()
const mockFrom = jest.fn()
const mockRpc = jest.fn()

jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: mockFrom, rpc: mockRpc }) }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' } }) }))
jest.mock('@/app/context/RobotsContext', () => ({
  useRobots: () => ({
    getAllInstances: mockGetAllInstances,
    getInstanceById: (id: string) => mockInstances.find(instance => instance.id === id),
    refreshRobots: mockRefreshRobots, isLoading: false, refreshCount: 0,
  }),
}))
jest.mock('@/app/context/LayoutContext', () => ({
  useLayout: () => ({ isLayoutCollapsed: false, robotsViewMode: mockMode, setRobotsViewMode: mockSetMode }),
}))
jest.mock('@/app/context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', isDarkMode: false }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock('@/app/hooks/use-mobile-view', () => ({ useIsMobile: () => false }))
jest.mock('@/app/robots/use-robots-billing-wake', () => ({ useRobotsBillingWake: () => {} }))
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(`mode=${mockMode}&instance=a`),
  usePathname: () => '/robots', useRouter: () => ({ replace: jest.fn() }),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockMode = 'agent'
})

it('keeps the active canvas and non-archived tabs without issuing a site-wide dashboard read', async () => {
  const view = renderHook(() => useRobotsController())
  for (const mode of ['imprenta', 'workflow', 'agent']) {
    mockMode = mode
    view.rerender()
    await act(async () => {})
    expect(view.result.current.activeRobotInstance?.id).toBe('a')
    expect(view.result.current.tabInstances.map(row => row.id)).toEqual(['a'])
    expect(view.result.current.allInstances.map(row => row.id)).toEqual(['a', 'archived'])
    expect(view.result.current.isCanvasMode).toBe(mode !== 'agent')
    act(() => view.result.current.setIsBrowserModalOpen(true))
    expect(mockFrom).not.toHaveBeenCalled()
    expect(mockRpc).not.toHaveBeenCalled()
  }
})
