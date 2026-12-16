import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react"
import { StrictMode, type ReactNode } from "react"
import { SiteProvider, useSite } from "@/app/context/SiteContext"
import { SiteSelector } from "@/app/components/navigation/SiteSelector"
import type { Site } from "@/app/context/site-types"
import { fetchAccessibleSitesClient } from "@/lib/sites/fetch-accessible-sites"
import { cacheSiteSelection, SITE_SELECTION_CACHE_KEY } from "@/app/context/site-selection-cache"
import { SITE_HYDRATION_TIMEOUT_MS } from "@/app/context/site-loading-lifecycle"

const mockSession = { user: { id: "owner" } }
let mockAuth: (event: string, session: unknown) => void
const mockSettings = jest.fn()
const mockEffectiveRole = jest.fn()
const mockRouter = { push: jest.fn(), replace: jest.fn() }
jest.mock('next/navigation', () => ({ usePathname: () => window.location.pathname, useRouter: () => mockRouter }))
const mockClient = {
  auth: {
    getSession: jest.fn(async () => ({ data: { session: mockSession } })),
    getUser: jest.fn(async () => ({ data: { user: mockSession.user }, error: null })),
    onAuthStateChange: (callback: typeof mockAuth) => {
      mockAuth = callback
      return { data: { subscription: { unsubscribe: jest.fn() } } }
    },
  },
  rpc: () => ({ retry: () => ({ abortSignal: mockEffectiveRole }) }),
  from: () => ({ select: () => ({ eq: () => ({ abortSignal: () => ({ maybeSingle: mockSettings }), single: mockSettings }) }) }),
  channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
  removeChannel: jest.fn(),
}
jest.mock("@/lib/supabase/client", () => ({ createClient: () => mockClient }))
jest.mock("@/lib/sites/fetch-accessible-sites", () => ({ fetchAccessibleSitesClient: jest.fn() }))
jest.mock("@/app/context/site-resource-sync", () => ({ useSiteResourceSync: jest.fn() }))
jest.mock("@/app/components/auth/auth-context", () => ({ useAuthContext: () => ({ user: mockSession.user, isLoading: false }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/lib/demo-utils", () => ({
  isDemoModeActive: () => false, getDemoSiteId: () => null, isRealSiteId: () => true,
  resolvePreferredSiteId: ({ savedSiteId }: { savedSiteId: string }) => savedSiteId,
}))

const first = { id: "11111111-1111-4111-8111-111111111111", name: "First",
  logo_url: "logo", description: "Description", user_id: "owner" } as Site
const second = { ...first, id: "22222222-2222-4222-8222-222222222222", name: "Second" }
const response = (sites: Site[] = [first, second]) => ({ sites, error: null, unauthorized: false, aborted: false })
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
function mount(strict = false) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SiteProvider><SiteSelector />{children}</SiteProvider>
  )
  return renderHook(() => useSite(), { wrapper: strict
    ? ({ children }) => <StrictMode>{wrapper({ children })}</StrictMode> : wrapper })
}
beforeEach(() => {
  window.history.replaceState({}, "", "/")
  jest.clearAllMocks()
  mockSettings.mockReset().mockResolvedValue({ data: { about: "Hydrated settings" }, error: null })
  mockEffectiveRole.mockReset().mockResolvedValue({ data: 'owner', error: null })
  mockClient.auth.getSession.mockReset().mockResolvedValue({ data: { session: mockSession } })
  jest.mocked(fetchAccessibleSitesClient).mockReset().mockResolvedValue(response())
  localStorage.clear()
  sessionStorage.clear()
  localStorage.setItem("currentSiteId", first.id)
  cacheSiteSelection("owner", first)
})

it("shows the cached project and recovers its list on reconnect without rehydrating POS settings", async () => {
  jest.useFakeTimers()
  window.history.replaceState({}, "", "/pos")
  sessionStorage.setItem("preventAutoRefresh", "true")
  try {
    jest.mocked(fetchAccessibleSitesClient).mockReturnValueOnce(new Promise(() => {}))
    const { result } = mount()
    await act(async () => { await Promise.resolve() })
    expect(result.current.sites).toEqual([])
    expect(screen.getByRole("button", { name: "First" })).toBeInTheDocument()
    expect(result.current.isLoading).toBe(false)
    await act(async () => jest.advanceTimersByTime(SITE_HYDRATION_TIMEOUT_MS))
    expect(screen.getByRole("button", { name: "First" })).toBeInTheDocument()
    await act(async () => jest.advanceTimersByTime(5_000))
    expect(fetchAccessibleSitesClient).toHaveBeenCalledTimes(1)
    await act(async () => window.dispatchEvent(new Event('online')))
    expect(fetchAccessibleSitesClient).toHaveBeenCalledTimes(2)
    expect(result.current.sites).toHaveLength(2)
    expect(result.current.currentSite?.id).toBe(first.id)
    expect(result.current.isLoading).toBe(false)
    expect(mockSettings).toHaveBeenCalledTimes(1)
    await act(async () => jest.advanceTimersByTime(120_000))
    expect(fetchAccessibleSitesClient).toHaveBeenCalledTimes(2)
  } finally {
    window.history.replaceState({}, "", "/")
    jest.useRealTimers()
  }
})

it("does not bypass POS refresh prevention once the list has loaded", async () => {
  window.history.replaceState({}, "", "/pos")
  sessionStorage.setItem("preventAutoRefresh", "true")
  const { result } = mount()
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  await act(async () => { await result.current.refreshSites({ recoverMissingList: true }) })
  expect(fetchAccessibleSitesClient).toHaveBeenCalledTimes(1)
  window.history.replaceState({}, "", "/")
})

it("offers recovery instead of an empty-project message when opening a cached selector", async () => {
  jest.mocked(fetchAccessibleSitesClient).mockReturnValueOnce(new Promise(() => {}))
  const { result } = mount()
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  fireEvent.keyDown(screen.getByRole("button", { name: "First" }), { key: "Enter" })
  expect(await screen.findByText(/project list is not available yet/i)).toBeInTheDocument()
  expect(screen.queryByText("layout.sidebar.noProjectsFound")).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Choose project" })).toBeInTheDocument()
  expect(mockSettings).toHaveBeenCalledTimes(1)
})

it("prefers the newer auth event over a pending session read, including shared sites", async () => {
  const session = deferred<{ data: { session: typeof mockSession } }>()
  mockClient.auth.getSession.mockReturnValueOnce(session.promise)
  const { result } = mount()
  await waitFor(() => expect(mockClient.auth.getSession).toHaveBeenCalledTimes(1))
  act(() => mockAuth("SIGNED_IN", { user: { id: "other-owner" } }))
  await act(async () => session.resolve({ data: { session: mockSession } }))
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  expect(result.current.sites).toHaveLength(2)
  expect(result.current.currentSite).toBeNull()
  expect(mockSettings).not.toHaveBeenCalled()
  expect(localStorage.getItem(SITE_SELECTION_CACHE_KEY)).toBeNull()
  expect(localStorage.getItem("currentSiteId")).toBeNull()
})

it.each([false, true])("requires explicit selection after removal with the real sidebar (StrictMode=%s)", async strict => {
  const { result } = mount(strict)
  await waitFor(() => expect(result.current.currentSite?.settings?.about).toBe("Hydrated settings"))
  jest.mocked(fetchAccessibleSitesClient).mockResolvedValueOnce(response([second]))
  await act(async () => { await result.current.refreshSites() })
  expect(result.current.sites).toHaveLength(1)
  expect(result.current.currentSite).toBeNull()
  expect(localStorage.getItem("currentSiteId")).toBeNull()
  expect(localStorage.getItem(SITE_SELECTION_CACHE_KEY)).toBeNull()
  expect(result.current.workspaceAccessLost).toBe(true)
  await act(async () => { await result.current.setCurrentSite(second) })
  expect(result.current.currentSite?.id).toBe(second.id)
  expect(result.current.workspaceAccessLost).toBe(false)
})

it('clears previously published projects immediately on a fresh location denial', async () => {
  const { result } = mount(true)
  await waitFor(() => expect(result.current.sites).toHaveLength(2))
  jest.mocked(fetchAccessibleSitesClient).mockResolvedValueOnce({ ...response([]), forbidden: true })
  await act(async () => { await result.current.refreshSites() })
  expect(result.current.sites).toEqual([])
  expect(result.current.currentSite).toBeNull()
  expect(result.current.error?.message).toContain('not permitted')
  expect(localStorage.getItem(SITE_SELECTION_CACHE_KEY)).toBeNull()
  expect(localStorage.getItem('currentSiteId')).toBeNull()
})

it.each([true, false])('opens the new project with a stale directory (first project: %s)', async firstProject => {
  jest.useFakeTimers()
  try {
    window.history.replaceState({}, '', '/create-site')
    if (firstProject) localStorage.clear()
    const previous = firstProject ? [] : [first]
    const lateList = deferred<ReturnType<typeof response>>()
    jest.mocked(fetchAccessibleSitesClient).mockResolvedValueOnce(response(previous))
      .mockReturnValueOnce(lateList.promise).mockResolvedValue(response([...previous, second]))
    const view = mount()
    await act(async () => {})
    expect(view.result.current.sites.map(site => site.id)).toEqual(previous.map(site => site.id))
    // A read started before the insert must not replace the post-create list.
    window.history.replaceState({}, '', '/projects')
    await act(async () => { void view.result.current.refreshSites() })
    window.history.replaceState({}, '', '/create-site')
    await act(async () => { await view.result.current.selectCreatedSite(second.id) })
    expect(fetchAccessibleSitesClient).toHaveBeenLastCalledWith(mockClient,
      { signal: expect.any(AbortSignal), fresh: true, hasLocalSession: true })
    window.history.replaceState({}, '', '/settings?tab=ads-connectors')
    view.rerender()
    await act(async () => { lateList.resolve(response(previous)); await jest.advanceTimersByTimeAsync(1_100) })
    expect(view.result.current.currentSite).toMatchObject({ id: second.id, settings_read_status: 'loaded' })
    expect(view.result.current.requestScope).toEqual({ actorId: 'owner', siteId: second.id })
    expect(view.result.current.sites.map(site => site.id)).toEqual([...previous, second].map(site => site.id))
    expect(view.result.current.sitesLoaded).toBe(true)
    expect(localStorage.getItem('currentSiteId')).toBe(second.id)
    expect(mockRouter.push).not.toHaveBeenCalled()
    expect(mockRouter.replace).not.toHaveBeenCalled()
    // The guard remains active on this route: actual removal still redirects.
    jest.mocked(fetchAccessibleSitesClient).mockResolvedValue(response(previous))
    mockEffectiveRole.mockResolvedValue({ data: null, error: null })
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await act(async () => jest.advanceTimersByTimeAsync(1_100))
    expect(mockRouter.replace).toHaveBeenCalledWith('/projects')
  } finally { jest.useRealTimers() }
})

it.each([
  ['absent', response([first])],
  ['cached only', { ...response([first, second]), authoritative: false }],
  ['location restricted', { ...response([]), forbidden: true }],
])('does not open a created ID when fresh directory verification is %s', async (_, directory) => {
  jest.mocked(fetchAccessibleSitesClient).mockResolvedValueOnce(response([first])).mockResolvedValueOnce(directory)
  const { result } = mount()
  await waitFor(() => expect(result.current.sitesLoaded).toBe(true))
  await act(async () => { await expect(result.current.selectCreatedSite(second.id)).rejects.toThrow() })
  expect(result.current.sites.some(site => site.id === second.id)).toBe(false)
  expect(result.current.currentSite?.id).not.toBe(second.id)
  expect(localStorage.getItem('currentSiteId')).not.toBe(second.id)
})

it('requires settled settings before completing the handoff, and allows a retry', async () => {
  const { result } = mount()
  await waitFor(() => expect(result.current.sitesLoaded).toBe(true))
  mockSettings.mockResolvedValueOnce({ data: null, error: { message: 'Unavailable' } })
  await act(async () => { await expect(result.current.selectCreatedSite(second.id)).rejects.toThrow() })
  expect(result.current.currentSite).toBeNull()
  await act(async () => { await result.current.selectCreatedSite(second.id) })
  expect(result.current.currentSite).toMatchObject({ id: second.id, settings_read_status: 'loaded' })
})

it('clears a confirmed lost workspace even if the initial list still included it', async () => {
  window.history.replaceState({}, '', '/records')
  const { result } = mount()
  await waitFor(() => expect(result.current.currentSite?.settings?.about).toBe('Hydrated settings'))
  jest.mocked(fetchAccessibleSitesClient).mockResolvedValue(response([second]))
  mockEffectiveRole.mockResolvedValue({ data: null, error: null })
  await act(async () => { window.dispatchEvent(new Event('online')) })
  expect(result.current.currentSite).toBeNull()
  expect(result.current.requestScope).toBeNull()
  expect(result.current.sites.map(site => site.id)).toEqual([second.id])
  expect(result.current.workspaceAccessLost).toBe(true)
  expect(localStorage.getItem('currentSiteId')).toBeNull()
  expect(document.cookie).not.toContain('mf_current_site_id=')
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/projects'))
})

it('retires slow settings with a definitive location denial', async () => {
  const settings = deferred<{ data: { about: string }; error: null }>()
  mockSettings.mockReturnValueOnce(settings.promise)
  jest.mocked(fetchAccessibleSitesClient).mockResolvedValue({ ...response([]), forbidden: true })
  const { result } = mount()
  await waitFor(() => expect(result.current.error?.message).toContain('not permitted'))
  await act(async () => settings.resolve({ data: { about: 'Old settings' }, error: null }))
  expect(result.current.currentSite).toBeNull()
  expect(result.current.sites).toEqual([])
  expect(result.current.isLoading).toBe(false)
})

it.each(["success", "denial", "signout"])("retries the list independently of slow settings: %s", async outcome => {
  jest.useFakeTimers()
  try {
    const settings = deferred<{ data: { about: string }; error: null }>()
    mockSettings.mockReturnValueOnce(settings.promise)
    jest.mocked(fetchAccessibleSitesClient).mockImplementation(jest.requireActual('@/lib/sites/fetch-accessible-sites').fetchAccessibleSitesClient)
    const denied = { ok: false, status: 401, json: async () => ({ error: 'Not authenticated' }) } as Response
    const transport = jest.mocked(global.fetch).mockResolvedValue(denied)
    if (outcome === "success") transport.mockResolvedValueOnce(denied)
      .mockResolvedValue({ ok: true, status: 200, json: async () => response() } as Response)
    const { result } = mount()
    await act(async () => { await Promise.resolve() })
    expect(mockSettings).toHaveBeenCalledTimes(1)
    if (outcome === "signout") act(() => mockAuth("SIGNED_OUT", null))
    await act(async () => jest.advanceTimersByTime(400))
    expect(transport).toHaveBeenCalledTimes(outcome === "signout" ? 1 : 2)
    if (outcome === "success") {
      expect(result.current.sites).toHaveLength(2)
      expect(result.current.isLoading).toBe(true)
    } else {
      await act(async () => jest.advanceTimersByTimeAsync(700))
      expect(transport).toHaveBeenCalledTimes(outcome === "signout" ? 1 : 2)
      expect(result.current.currentSite).toBeNull()
      expect(result.current.isLoading).toBe(false)
    }
    await act(async () => settings.resolve({ data: { about: "Hydrated settings" }, error: null }))
    expect(result.current.currentSite?.id ?? null).toBe(outcome === "success" ? first.id : null)
    expect(mockSettings).toHaveBeenCalledTimes(1)
    expect(result.current.isLoading).toBe(false)
  } finally { jest.useRealTimers() }
})

it("shares the original deadline with a stalled retry and ignores its late success", async () => {
  jest.useFakeTimers()
  try {
    const retry = deferred<Response>()
    jest.mocked(fetchAccessibleSitesClient).mockImplementation(jest.requireActual('@/lib/sites/fetch-accessible-sites').fetchAccessibleSitesClient)
    jest.mocked(global.fetch)
      .mockResolvedValueOnce({ status: 503 } as Response)
      .mockReturnValueOnce(retry.promise)
    const { result } = mount()
    await act(async () => { await Promise.resolve() })
    await act(async () => jest.advanceTimersByTime(400))
    expect(global.fetch).toHaveBeenCalledTimes(2)
    await act(async () => jest.advanceTimersByTime(SITE_HYDRATION_TIMEOUT_MS - 400))
    expect(result.current.error?.message).toContain("timed out")
    expect(result.current.currentSite?.id).toBe(first.id)
    await act(async () => retry.resolve({ status: 200, ok: true, json: async () => response([]) } as Response))
    expect(result.current.currentSite?.id).toBe(first.id)
    expect(result.current.sites).toEqual([])
    expect(result.current.isLoading).toBe(false)
  } finally { jest.useRealTimers() }
})