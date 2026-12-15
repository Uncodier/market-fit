import { act, renderHook, waitFor } from '@testing-library/react'
import { useInstanceBrowserPage, useInstanceBrowserStats } from '@/app/components/robots/use-instance-browser-data'
import { instanceMatchesTab } from '@/app/components/robots/instance-browser-model'
import type { RobotDashboardArgs, RobotDashboardSummary } from '@/lib/types/database-robot-dashboard.types'

const mockRpc = jest.fn()
const mockFrom = jest.fn()
const mockPublicUrl = jest.fn((path: string) => ({ data: { publicUrl: `https://assets.example/${path}` } }))
const mockStorage = jest.fn(() => ({ getPublicUrl: mockPublicUrl }))
let mockActor = 'alice', mockSite = 'site-a', mockRevision: number | null = 1
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: mockRpc, from: mockFrom, storage: { from: mockStorage } }) }))
jest.mock('@/app/components/auth/auth-context', () => ({ useAuthContext: () => ({ user: { id: mockActor }, isLoading: false }) }))
jest.mock('@/app/context/robot-dashboard-scope', () => ({ useRobotDashboardScope: () => mockRevision === null ? null : { siteId: mockSite, actorId: mockActor, revision: mockRevision } }))

function row(id: string, extra: Partial<RobotDashboardSummary> = {}): RobotDashboardSummary {
  return { instance_id: id, node_count: 1003, workflow_count: 3, asset_count: 0, requirement_count: 4,
    user_message: null, agent_message: null, recent_assets: null, avatar_path: null, ...extra }
}
const ok = (data: RobotDashboardSummary[]) => ({ data, error: null })
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
const args = (ids: string[], flags: Partial<RobotDashboardArgs> = {}) => ({ p_site_id: mockSite, p_instance_ids: ids,
  p_include_nodes: false, p_include_counts: false, p_include_avatar: false, p_include_messages: false, p_include_recent_assets: false, ...flags })
const countFlags = { p_include_nodes: true, p_include_counts: true }
const detailFlags = { p_include_avatar: true, p_include_messages: true }
const rpcName = 'get_robot_dashboard_summaries'

beforeEach(() => {
  mockActor = 'alice'; mockSite = 'site-a'; mockRevision = 1
  jest.clearAllMocks()
  mockRpc.mockReset().mockImplementation((_name, a: RobotDashboardArgs) => Promise.resolve(ok(a.p_instance_ids.map(id => row(id)))))
})
afterEach(() => { jest.useRealTimers(); expect(mockFrom).not.toHaveBeenCalled() }) // No raw node, requirement or log fan-out.

it('classifies all active rows, not archived rows, without fabricating counts for pending, null or RLS-omitted data', async () => {
  const pending = deferred<ReturnType<typeof ok>>()
  mockRpc.mockReturnValueOnce(pending.promise)
  const instances = [{ id: 'b' }, { id: 'c' }, { id: 'a' }, { id: 'a' }, { id: 'archived', is_archived: true }]
  const view = renderHook(({ list }) => useInstanceBrowserStats(mockSite, list), { initialProps: { list: instances } })
  expect(view.result.current.isLoading).toBe(true)
  expect(view.result.current.stats).toEqual({})
  expect(instanceMatchesTab(view.result.current.stats.a, 'requirements')).toBe(true)
  await act(async () => pending.resolve(ok([row('a', { requirement_count: null }), row('b', { requirement_count: 0 })])))
  expect(mockRpc.mock.calls).toEqual([[rpcName, args(['a', 'b', 'c'], countFlags)]])
  expect(view.result.current.isLoading).toBe(false)
  expect(view.result.current.stats).toEqual({
    a: { nodes: 1003, workflows: 3, assets: 0, requirements: undefined }, b: { nodes: 1003, workflows: 3, assets: 0, requirements: 0 },
  })
  expect(instanceMatchesTab(view.result.current.stats.a, 'requirements')).toBe(true)
  expect(instanceMatchesTab(view.result.current.stats.b, 'requirements')).toBe(false)
  view.rerender({ list: [...instances].reverse().map(i => ({ ...i, name: 'Renamed' })) })
  await act(async () => {})
  expect(mockRpc).toHaveBeenCalledTimes(1)
})

it('resolves independent page fields while counts are pending; archived pages include their own counts', async () => {
  const pending = deferred<ReturnType<typeof ok>>()
  const preview = { message: '', created_at: '2026-01-01', attachment_count: 1, attachment_name: 'brief.pdf' }
  mockRpc.mockImplementation((_name, a: RobotDashboardArgs) => a.p_include_messages
    ? Promise.resolve(ok(a.p_instance_ids.map(id => row(id, { avatar_path: `${id}.png`, user_message: preview })))) : pending.promise)
  const view = renderHook(({ archived }) => ({ all: useInstanceBrowserStats(mockSite, [{ id: 'a' }]),
    page: useInstanceBrowserPage(mockSite, [archived ? 'archived' : 'a'], archived) }), { initialProps: { archived: false } })
  await waitFor(() => expect(view.result.current.page.isLoading).toBe(false))
  expect(view.result.current.all.stats).toEqual({})
  expect(view.result.current.page.details.a).toEqual({ avatarUrl: 'https://assets.example/a.png', preview: '[Attachment: brief.pdf]', stats: undefined })
  view.rerender({ archived: true })
  expect(view.result.current.page.details).toEqual({})
  await waitFor(() => expect(view.result.current.page.details.archived?.stats?.assets).toBe(0))
  await act(async () => pending.resolve(ok([row('a')])))
  expect(view.result.current.all.stats.a.requirements).toBe(4)
  expect(mockRpc.mock.calls).toEqual([[rpcName, args(['a'], countFlags)], [rpcName, args(['a'], detailFlags)],
    [rpcName, args(['archived'], { ...detailFlags, ...countFlags })]])
  expect(mockStorage.mock.calls).toEqual([['assets'], ['assets']])
})

it('restores fresh counts only at a visible refresh; keeps confirmed counts for unfinished batches and drops newly hidden rows', async () => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
  const ids = Array.from({ length: 51 }, (_, n) => `id-${String(n).padStart(2, '0')}`)
  const instances = ids.map(id => ({ id })), pending = deferred<ReturnType<typeof ok>>()
  const view = renderHook(() => useInstanceBrowserStats(mockSite, instances))
  await act(async () => {})
  expect(mockRpc).toHaveBeenCalledTimes(2)
  await act(async () => jest.advanceTimersByTime(59_000))
  await act(async () => window.dispatchEvent(new Event('focus')))
  expect(mockRpc).toHaveBeenCalledTimes(2)
  mockRpc.mockResolvedValueOnce(ok(ids.slice(1, 50).map(id => row(id, { requirement_count: 5 })))).mockReturnValueOnce(pending.promise)
  await act(async () => jest.advanceTimersByTime(6_000))
  expect(mockRpc.mock.calls.slice(2)).toEqual([[rpcName, args(ids.slice(0, 50), countFlags)], [rpcName, args(ids.slice(50), countFlags)]])
  expect(view.result.current.stats[ids[0]]).toBeUndefined() // An omitted row is not the old successful summary.
  expect(view.result.current.stats[ids[1]].requirements).toBe(5)
  expect(view.result.current.stats[ids[50]].requirements).toBe(4)
  await act(async () => window.dispatchEvent(new Event('online')))
  expect(mockRpc).toHaveBeenCalledTimes(4)
  await act(async () => pending.resolve(ok([row(ids[50], { requirement_count: 8 })])))
  expect(view.result.current.stats[ids[50]].requirements).toBe(8)
  expect(view.result.current.isLoading).toBe(false)
  view.unmount()
})

it('aborts both readers when closed or permission is pending and ignores late completions after reopening', async () => {
  const stale = deferred<ReturnType<typeof ok>>()
  const signals: AbortSignal[] = []
  mockRpc.mockImplementationOnce(() => ({ abortSignal(s: AbortSignal) { signals.push(s); return stale.promise } }))
    .mockImplementationOnce(() => ({ abortSignal(s: AbortSignal) { signals.push(s); return stale.promise } }))
  const view = renderHook(({ site }) => ({ all: useInstanceBrowserStats(site, [{ id: 'a' }]), page: useInstanceBrowserPage(site, ['a'], true) }),
    { initialProps: { site: undefined as string | undefined } })
  await act(async () => {})
  expect(mockRpc).not.toHaveBeenCalled()
  view.rerender({ site: mockSite })
  await waitFor(() => expect(signals).toHaveLength(2))
  mockRevision = null; view.rerender({ site: mockSite })
  expect(signals.every(signal => signal.aborted)).toBe(true)
  expect(view.result.current.all.isLoading).toBe(false)
  expect(view.result.current.page.details).toEqual({})
  mockRevision = 2; view.rerender({ site: mockSite })
  await waitFor(() => expect(view.result.current.page.details.a?.stats?.requirements).toBe(4))
  await act(async () => stale.resolve(ok([row('a', { requirement_count: 99, avatar_path: 'secret.png' })])))
  expect(view.result.current.all.stats.a.requirements).toBe(4)
  expect(view.result.current.page.details.a).toMatchObject({ stats: { requirements: 4 }, avatarUrl: null })
  expect(mockPublicUrl).not.toHaveBeenCalled()
  view.rerender({ site: undefined })
  expect(view.result.current.all.stats).toEqual({})
  expect(view.result.current.page.details).toEqual({})
  expect(mockRpc).toHaveBeenCalledTimes(4)
  await act(async () => {})
})

it('retires a pending detail batch when archived fields become necessary, even with the same requested IDs', async () => {
  const ids = Array.from({ length: 52 }, (_, n) => `id-${String(n).padStart(2, '0')}`)
  const stale = deferred<ReturnType<typeof ok>>()
  let signal: AbortSignal | undefined
  mockRpc.mockImplementationOnce(() => ({ abortSignal(s: AbortSignal) { signal = s; return stale.promise } }))
  const view = renderHook(({ archived }) => useInstanceBrowserPage(mockSite, ids, archived), { initialProps: { archived: false } })
  await waitFor(() => expect(signal).toBeDefined())
  view.rerender({ archived: true })
  expect(signal?.aborted).toBe(true)
  await waitFor(() => expect(view.result.current.details[ids[51]]?.stats?.assets).toBe(0))
  await act(async () => stale.resolve(ok(ids.slice(0, 50).map(id => row(id, { avatar_path: 'old-page.png' })))))
  expect(mockRpc.mock.calls).toEqual([[rpcName, args(ids.slice(0, 50), detailFlags)],
    [rpcName, args(ids.slice(0, 50), { ...detailFlags, ...countFlags })], [rpcName, args(ids.slice(50), { ...detailFlags, ...countFlags })]])
  expect(view.result.current.details[ids[0]]).toMatchObject({ avatarUrl: null, stats: { requirements: 4, workflows: 3 } })
  expect(mockPublicUrl).not.toHaveBeenCalled()
})

it('refreshes stale previews and counts on wake before the next polling tick, once per dataset', async () => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
  const view = renderHook(() => ({ stats: useInstanceBrowserStats(mockSite, [{ id: 'a' }]), page: useInstanceBrowserPage(mockSite, ['a'], false) }))
  await act(async () => {})
  expect(view.result.current.page.details.a.preview).toBe('')
  jest.setSystemTime(Date.now() + 60_001)
  mockRpc.mockImplementation((_name, a: RobotDashboardArgs) => Promise.resolve(ok([row('a', a.p_include_messages ? {
    agent_message: { created_at: '2026-01-02', message: 'Updated', attachment_count: 0, attachment_name: null },
  } : { requirement_count: 12 })])))
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')) })
  expect(view.result.current.stats.stats.a.requirements).toBe(12)
  expect(view.result.current.page.details.a.preview).toBe('Updated')
  expect(mockRpc.mock.calls.slice(2)).toEqual([[rpcName, args(['a'], countFlags)], [rpcName, args(['a'], detailFlags)]])
})

it('masks previous-site counts immediately; a failed replacement leaves unknown counts until an explicit retry', async () => {
  const view = renderHook(({ site }) => useInstanceBrowserStats(site, [{ id: 'a' }]), { initialProps: { site: mockSite } })
  await waitFor(() => expect(view.result.current.stats.a.requirements).toBe(4))
  mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'denied' } })
  mockSite = 'site-b'; view.rerender({ site: mockSite })
  expect(view.result.current.stats).toEqual({})
  await waitFor(() => expect(view.result.current.error).toBeTruthy())
  expect(instanceMatchesTab(view.result.current.stats.a, 'nodes')).toBe(true)
  mockRpc.mockResolvedValueOnce(ok([row('a', { node_count: 0, workflow_count: 0, requirement_count: 0 })]))
  await act(async () => view.result.current.retry())
  expect(view.result.current.stats.a).toEqual({ nodes: 0, workflows: 0, assets: 0, requirements: 0 })
  expect(view.result.current.error).toBeNull()
  expect(instanceMatchesTab(view.result.current.stats.a, 'nodes')).toBe(false)
  expect(mockRpc.mock.calls.slice(1)).toEqual(Array.from({ length: 2 }, () => [rpcName, args(['a'], countFlags)]))
})
