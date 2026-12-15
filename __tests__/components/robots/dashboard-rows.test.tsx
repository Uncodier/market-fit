import { StrictMode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useRobotDashboardRows } from '@/app/components/robots/use-robot-dashboard-rows'
import type { RobotDashboardArgs } from '@/lib/types/database-robot-dashboard.types'

let mockUser: string | undefined
let mockLoading = false
let mockSite = 'site'
let mockRevision: number | null = 1
const mockRpc = jest.fn()
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: mockRpc }) }))
jest.mock('@/app/components/auth/auth-context', () => ({ useAuthContext: () => ({ user: mockUser && { id: mockUser }, isLoading: mockLoading }) }))
jest.mock('@/app/context/robot-dashboard-scope', () => ({ useRobotDashboardScope: () => mockRevision === null ? null : ({ siteId: mockSite, actorId: mockUser, revision: mockRevision }) }))
function ok(ids: string[], path = 'avatar') {
  return { data: ids.map(instance_id => ({ instance_id, avatar_path: path })), error: null }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}
const useAvatarRows = (p: { ids: string[]; site?: string }) => useRobotDashboardRows(p.site, p.ids, { avatar: true })

beforeEach(() => {
  mockUser = 'alice'; mockLoading = false
  mockSite = 'site'; mockRevision = 1
  mockRpc.mockReset().mockImplementation((_fn, args: RobotDashboardArgs) => Promise.resolve(ok(args.p_instance_ids)))
})

describe('bounded dashboard reads', () => {
  it('batches unique IDs sequentially, skips unused data and ignores list identity/order changes', async () => {
    const first = deferred<ReturnType<typeof ok>>()
    mockRpc.mockImplementationOnce(() => first.promise)
    const ids = Array.from({ length: 106 }, (_, i) => `row-${i}`)
    const view = renderHook(useAvatarRows, { initialProps: { site: 'site', ids: [...ids, ids[1]] }, wrapper: StrictMode })
    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1))
    const [fn, args] = mockRpc.mock.calls[0]
    expect(fn).toBe('get_robot_dashboard_summaries')
    expect(args).toMatchObject({ p_site_id: 'site', p_include_avatar: true, p_include_counts: false, p_include_messages: false })
    await act(async () => first.resolve(ok(args.p_instance_ids)))
    await waitFor(() => expect(Object.keys(view.result.current.rows)).toHaveLength(106))
    expect(mockRpc.mock.calls.map(([, a]) => a.p_instance_ids.length)).toEqual([50, 50, 6])
    view.rerender({ site: 'site', ids: [...ids].reverse() })
    expect(mockRpc).toHaveBeenCalledTimes(3)
  })

  it('aborts on site change, ignores late results, and hides old-site or old-account rows immediately', async () => {
    mockSite = 'site-a'
    const delayed = deferred<ReturnType<typeof ok>>()
    let signal!: AbortSignal
    mockRpc.mockImplementationOnce(() => ({ abortSignal(s: AbortSignal) { signal = s; return delayed.promise } }))
    const view = renderHook(useAvatarRows, { initialProps: { site: 'site-a', ids: ['a'] } })
    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1))
    mockSite = 'site-b'
    view.rerender({ site: 'site-b', ids: ['b'] })
    expect(signal.aborted).toBe(true)
    expect(view.result.current.rows).toEqual({})
    await waitFor(() => expect(view.result.current.rows.b).toBeDefined())
    await act(async () => delayed.resolve(ok(['a'])))
    expect(view.result.current.rows.a).toBeUndefined()
    mockUser = 'bob'
    mockRpc.mockResolvedValueOnce(ok([])) // same site, different instance visibility
    view.rerender({ site: 'site-b', ids: ['b'] })
    expect(view.result.current.rows).toEqual({})
    await waitFor(() => expect(view.result.current.isLoading).toBe(false))
    expect(view.result.current.rows).toEqual({})
  })

  it('does not query until authenticated; exposes failures and retries without a per-ID fallback', async () => {
    mockUser = undefined
    const props = { site: 'site', ids: ['a'] }
    const view = renderHook(useAvatarRows, { initialProps: props })
    await act(async () => {})
    expect(mockRpc).not.toHaveBeenCalled()
    mockUser = 'alice'; mockLoading = true; view.rerender(props)
    await act(async () => {})
    expect(mockRpc).not.toHaveBeenCalled()
    mockLoading = false
    mockRpc.mockResolvedValueOnce({ error: { code: '57014' }, data: null })
    view.rerender(props)
    await waitFor(() => expect(view.result.current.error).toBeTruthy())
    expect(mockRpc).toHaveBeenCalledTimes(1)
    act(view.result.current.retry)
    await waitFor(() => expect(view.result.current.rows.a).toBeDefined())
    expect(view.result.current.error).toBeNull()
    expect(mockRpc).toHaveBeenCalledTimes(2)
  })

  it('does not publish duplicate or unsolicited rows', async () => {
    mockRpc.mockResolvedValueOnce(ok(['foreign']))
    const view = renderHook(useAvatarRows, { initialProps: { site: 'site', ids: ['a'] } })
    await waitFor(() => expect(view.result.current.error).toBeTruthy())
    expect(view.result.current.rows).toEqual({})
  })

  it('never uses rows from a retired permission generation, even for the same site and user', async () => {
    const props = { site: 'site', ids: ['a'] }
    const view = renderHook(useAvatarRows, { initialProps: props })
    await waitFor(() => expect(view.result.current.rows.a).toBeDefined())
    mockRevision = null
    view.rerender(props)
    expect(view.result.current.rows).toEqual({})
    expect(mockRpc).toHaveBeenCalledTimes(1)
    mockRevision = 2
    mockRpc.mockResolvedValueOnce(ok([]))
    view.rerender(props)
    expect(view.result.current.rows).toEqual({})
    await waitFor(() => expect(view.result.current.isLoading).toBe(false))
    expect(view.result.current.rows).toEqual({})
    expect(mockRpc).toHaveBeenCalledTimes(2)
  })

  it('reuses only fresh entries when a new ID joins the same window; a denied page never gains a synthetic row', async () => {
    const props = { site: 'site', ids: ['first', 'denied'] }
    mockRpc.mockResolvedValueOnce(ok(['first']))
    const view = renderHook(useAvatarRows, { initialProps: props })
    await waitFor(() => expect(view.result.current.rows.first).toBeDefined())
    view.rerender({ ...props, ids: [...props.ids, 'next'] })
    await waitFor(() => expect(view.result.current.rows.next).toBeDefined())
    expect(view.result.current.rows.denied).toBeUndefined()
    expect(view.result.current.rows.first).toBeDefined()
    expect(mockRpc.mock.calls[1][1].p_instance_ids).toEqual(['next'])
  })
})