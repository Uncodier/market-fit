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
const mockReplace = jest.fn()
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
  useLayout: () => ({ isLayoutCollapsed: false, robotsViewMode: 'agent', setRobotsViewMode: mockSetMode }),
}))
jest.mock('@/app/context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', isDarkMode: false }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock('@/app/hooks/use-mobile-view', () => ({ useIsMobile: () => false }))
jest.mock('@/app/robots/use-robots-billing-wake', () => ({ useRobotsBillingWake: () => {} }))
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(`mode=${mockMode}&instance=a`),
  usePathname: () => '/robots', useRouter: () => ({ replace: mockReplace }),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockMode = 'agent'
})

it.each(['workflow', 'imprenta'])('uses the URL before the shared layout switches to %s', mode => {
  mockMode = mode
  const { result } = renderHook(() => useRobotsController())
  expect(result.current.viewMode).toBe(mode)
  expect(result.current.isCanvasMode).toBe(true)
  expect(mockSetMode).toHaveBeenCalledWith(mode)
})

function renameQuery() {
  const q = { update: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), maybeSingle: jest.fn() }
  mockFrom.mockReturnValue(q)
  return q
}

it.each([
  { data: { id: 'a' }, error: { message: 'Denied' } },
  { data: null, error: null },
  { data: { id: 'another' }, error: null },
])('does not publish an unconfirmed rename: %j', async response => {
  const q = renameQuery()
  q.maybeSingle.mockResolvedValue(response)
  const { result, rerender } = renderHook(() => useRobotsController())
  await expect(result.current.handleInstanceNameUpdate('a', 'Renamed', new AbortController().signal)).rejects.toThrow()
  rerender()
  expect(q.update).toHaveBeenCalledTimes(1)
  expect(mockRefreshRobots).not.toHaveBeenCalled()
  expect(mockReplace).not.toHaveBeenCalled()
})

it('requires a loaded same-site instance and only publishes a confirmed, scoped rename', async () => {
  const q = renameQuery()
  q.maybeSingle.mockResolvedValue({ data: { id: 'a' }, error: null })
  const { result } = renderHook(() => useRobotsController())
  const signal = new AbortController().signal
  mockInstances.push({ id: 'foreign', site_id: 'other-site', name: 'Foreign' })
  try {
    await expect(result.current.handleInstanceNameUpdate('foreign', 'Renamed', signal)).rejects.toThrow()
  } finally { mockInstances.pop() }
  expect(mockFrom).not.toHaveBeenCalled()
  await result.current.handleInstanceNameUpdate('a', '  New name  ', signal)
  expect(mockFrom.mock.calls).toEqual([['remote_instances']])
  expect(q.update.mock.calls).toEqual([[{ name: 'New name', updated_at: expect.any(String) }]])
  expect(q.eq.mock.calls).toEqual([['id', 'a'], ['site_id', 'site']])
  expect(q.select).toHaveBeenCalledWith('id')
  expect(mockRefreshRobots).toHaveBeenCalledWith('site')
  expect(mockReplace.mock.calls).toEqual([['/robots?mode=agent&instance=a&name=New+name', { scroll: false }]])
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
