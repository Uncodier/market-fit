import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { InstanceHeader } from '@/app/robots/instance-header'
import { useInstanceActions } from '@/app/robots/use-instance-actions'
import { previewRequestFixture } from './preview-request-fixture'

let mockPreview: ReturnType<typeof previewRequestFixture>
let mockRevision: number | null = 1
jest.mock('@/app/context/robot-dashboard-scope', () => ({ useRobotDashboardScope: () => mockRevision === null ? null : ({ siteId: 'site-a', actorId: 'owner', revision: mockRevision }) }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => mockPreview.client }))
jest.mock('@/app/components/auth/auth-context', () => ({ useAuthContext: () => ({ user: { id: 'owner' }, isLoading: false }) }))
jest.mock('@/app/components/ui/sticky-header', () => ({ StickyHeader: ({ children }: { children: ReactNode }) => <header>{children}</header> }))
jest.mock('@/app/components/robots/InstanceTabMenu', () => ({ InstanceTabMenu: () => null }))

const instances = Array.from({ length: 426 }, (_, i) => ({ id: `r${i}`, name: `Agent ${i}`, status: 'active' }))
const props = {
  currentSite: { id: 'site-a' }, isSiteContextReady: true, tabInstances: instances, searchParams: new URLSearchParams(),
  selectedInstanceId: 'r425', viewMode: 'agent', isLoadingRobots: false, deletingInstanceIds: new Set<string>(), refreshCount: 1,
} as unknown as ComponentProps<typeof InstanceHeader>

beforeEach(() => {
  mockRevision = 1
  mockPreview = previewRequestFixture()
})
afterEach(() => expect(mockPreview.unexpected).toEqual([]))

it('reads one batch for 6 tabs + 3 overflow avatars, not 426, and no tab data in artifact-only mode', async () => {
  const view = render(<InstanceHeader {...props} maxVisibleTabs={Infinity} />)
  await act(async () => {})
  expect(mockPreview.fetchPreview).not.toHaveBeenCalled()
  view.rerender(<InstanceHeader {...props} maxVisibleTabs={6} />)
  const ids = ['r0', 'r1', 'r2', 'r3', 'r4', 'r425', 'r5', 'r6', 'r7']
  await waitFor(() => expect(view.container.querySelectorAll('img')).toHaveLength(9))
  mockPreview.expectRead(0, ids)

  const withMarkers = (highlightId: string) => mockPreview.rows.mockImplementationOnce(batch => batch.map(id => ({
    id, avatar: [], markers: id === highlightId ? [{ id: 'first' }, { id: 'second' }] : [{ id: 'only' }],
  })))
  withMarkers('r1')
  view.rerender(<InstanceHeader {...props} maxVisibleTabs={6} viewMode="workflow" />)
  await waitFor(() => expect(screen.getByTestId('robot-tab-r1')).toHaveClass('bg-primary/10'))
  mockPreview.expectRead(1, ids, 'workflow')
  expect(screen.getByTestId('robot-tab-r2')).not.toHaveClass('bg-primary/10')
  withMarkers('r2')
  view.rerender(<InstanceHeader {...props} maxVisibleTabs={6} viewMode="imprenta" />)
  expect(screen.getByTestId('robot-tab-r1')).not.toHaveClass('bg-primary/10')
  await waitFor(() => expect(screen.getByTestId('robot-tab-r2')).toHaveClass('bg-primary/10'))
  mockPreview.expectRead(2, ids, 'imprenta')
  expect(screen.getByTestId('robot-tab-r1')).not.toHaveClass('bg-primary/10')
  view.rerender(<InstanceHeader {...props} maxVisibleTabs={3} searchParams={new URLSearchParams('artifact=true') as typeof props.searchParams} />)
  await act(async () => {})
  expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(3)
})

it('keeps tabs visible without a warning or retry button when previews fail', async () => {
  mockPreview.rows.mockImplementationOnce(() => { throw new TypeError('Connection lost') })
  const view = render(<InstanceHeader {...props} maxVisibleTabs={1} />)
  await act(async () => {})
  expect(mockPreview.rows).toHaveBeenCalledTimes(1)
  expect(screen.getByTestId('robot-tab-r425')).toBeVisible()
  expect(screen.queryByText('Tab previews are unavailable.')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  view.rerender(<InstanceHeader {...props} maxVisibleTabs={1} refreshCount={2} />)
  await waitFor(() => expect(view.container.querySelectorAll('img')).toHaveLength(4))
  const ids = ['r425', 'r0', 'r1', 'r2']
  mockPreview.expectRead(0, ids)
  mockPreview.expectRead(1, ids)
})

it('immediately drops the images on permission revision or denial', async () => {
  const header = () => <InstanceHeader {...props} maxVisibleTabs={1} />
  const view = render(header())
  await waitFor(() => expect(view.container.querySelectorAll('img')).toHaveLength(4))
  const src = screen.getByTestId('robot-tab-r425').querySelector('img')?.getAttribute('src')
  expect(decodeURIComponent(src ?? '')).toContain('https://example.test/r425.png')
  mockRevision = 2
  mockPreview.rows.mockReturnValueOnce([])
  view.rerender(header())
  expect(view.container.querySelectorAll('img')).toHaveLength(0)
  await waitFor(() => expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(2))
  mockPreview.expectRead(1, ['r425', 'r0', 'r1', 'r2'])
  mockRevision = null
  view.rerender(header())
  expect(mockPreview.fetchPreview.mock.calls[1][1]?.signal?.aborted).toBe(true)
  await act(async () => {})
  expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(2)
})

it('moves only persisted public Storage avatars to the gateway, including overflow avatars', async () => {
  const previous = process.env
  const legacy = 'https://former-project.supabase.co'
  const gateway = 'https://db.makinari.com'
  const path = '/storage/v1/object/public/assets/first%20page.png?cacheNonce=v2'
  const renderPath = '/storage/v1/render/image/public/assets/overflow.png?width=40'
  const signed = `${legacy}/storage/v1/object/sign/assets/file.png?token=opaque`
  const external = 'https://external.example/file.png'
  process.env = { ...previous, NEXT_PUBLIC_SUPABASE_URL: gateway, NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN: legacy }
  try {
    mockPreview.rows.mockReturnValueOnce([
      { id: 'r425', avatar: [{ file_path: legacy + path }] }, { id: 'r0', avatar: [{ file_path: legacy + renderPath }] },
      { id: 'r1', avatar: [{ file_path: signed }] }, { id: 'r2', avatar: [{ file_path: external }] },
    ])
    const view = render(<InstanceHeader {...props} maxVisibleTabs={1} />)
    await waitFor(() => expect(view.container.querySelectorAll('img')).toHaveLength(4))
    const urls = Array.from(view.container.querySelectorAll('img'), image => {
      const src = new URL(image.src)
      return src.pathname === '/_next/image' ? src.searchParams.get('url') : src.href
    })
    expect(urls).toEqual([gateway + path, gateway + renderPath, signed, external])
    expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(1)
  } finally { process.env = previous }
})

it('measures the mounted desktop header, not a mobile list or hidden artifact header', () => {
  jest.useFakeTimers()
  const priorObserver = globalThis.ResizeObserver
  const observe = jest.fn(), disconnect = jest.fn()
  let resize!: () => void
  const mockObserver = jest.fn((callback: () => void) => { resize = callback; return { observe, disconnect } })
  globalThis.ResizeObserver = mockObserver as unknown as typeof ResizeObserver
  try {
    const tabsContainerRef = { current: null as HTMLDivElement | null }
    const setMaxVisibleTabs = jest.fn()
    const base = { ...props, tabsContainerRef, setMaxVisibleTabs, setContainerWidth: jest.fn(), isMobile: true }
    const view = renderHook((input: typeof base) => useInstanceActions(input), { initialProps: base })
    act(() => jest.advanceTimersByTime(500))
    expect(jest.getTimerCount()).toBe(0)
    expect(mockObserver).not.toHaveBeenCalled()
    const container = document.createElement('div')
    let width = 0
    Object.defineProperty(container, 'clientWidth', { get: () => width })
    tabsContainerRef.current = container
    view.rerender({ ...base, isMobile: false })
    expect(observe).toHaveBeenCalledWith(container)
    expect(setMaxVisibleTabs).toHaveBeenLastCalledWith(Infinity)
    width = 1056
    act(() => { resize(); jest.advanceTimersByTime(150) })
    expect(setMaxVisibleTabs).toHaveBeenLastCalledWith(6)
    view.rerender({ ...base, isMobile: false, searchParams: new URLSearchParams('artifact=true') as typeof props.searchParams })
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(jest.getTimerCount()).toBe(0)
    view.unmount()
  } finally {
    globalThis.ResizeObserver = priorObserver
    jest.useRealTimers()
  }
})