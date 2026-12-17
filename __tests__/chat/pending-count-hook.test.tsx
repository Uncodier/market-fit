import { StrictMode, type ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { usePendingConversationTotal } from '@/app/hooks/usePendingConversationTotal'
import { createClient } from '@/lib/supabase/client'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
type Reply = { data: number | null; error?: { code: string } }
const rpc = jest.fn()
const wire = jest.fn<Promise<Reply>, [string, AbortSignal]>()
const retry = jest.fn()
beforeEach(() => {
  jest.useFakeTimers(); jest.clearAllMocks(); wire.mockReset()
  rpc.mockImplementation((_name: string, { p_site_id: site }: { p_site_id: string }) => {
    let signal: AbortSignal
    // PostgREST is lazy: each independent await on the *same* builder executes
    // the request again. A Promise mock alone cannot detect SQL-timeout replays.
    const builder = {
      retry: (enabled: boolean) => { retry(enabled); return builder },
      abortSignal: (value: AbortSignal) => { signal = value; return builder },
      then: (resolve: (reply: Reply) => void, reject: (error: unknown) => void) => wire(site, signal).then(resolve, reject),
    }
    return builder
  })
  jest.mocked(createClient).mockReturnValue({ rpc } as unknown as ReturnType<typeof createClient>)
})
afterEach(() => { jest.useRealTimers() })
function mount() {
  const cache = { provider: () => new Map() }
  const wrapper = ({ children }: { children: ReactNode }) => <StrictMode><SWRConfig value={cache}>{children}</SWRConfig></StrictMode>
  return renderHook(({ site, actor }) => usePendingConversationTotal(site, actor), { initialProps: { site: 'a', actor: 'owner' }, wrapper })
}
const flush = (ms = 0) => act(async () => { await jest.advanceTimersByTimeAsync(ms) })

it('does not replay an optional timeout; explicitly retries the count and distinguishes confirmed zero', async () => {
  wire.mockResolvedValueOnce({ data: null, error: { code: '57014' } }).mockResolvedValueOnce({ data: 0 })
  const { result } = mount()
  await flush(60_000)
  expect(wire).toHaveBeenCalledTimes(1)
  expect(retry).toHaveBeenCalledWith(false)
  expect(result.current).toMatchObject({ pendingTotal: null, countError: true })
  await act(async () => result.current.refreshPendingTotal())
  expect(wire).toHaveBeenCalledTimes(2)
  expect(result.current).toMatchObject({ pendingTotal: 0, countError: false })
})

it('serializes initial read and a burst of invalidations with one fresh post-write snapshot', async () => {
  let settle!: (response: Reply) => void
  wire.mockImplementationOnce(() => new Promise(resolve => { settle = resolve })).mockResolvedValueOnce({ data: 22 })
  const { result } = mount()
  await flush()
  const burst = Array.from({ length: 20 }, () => result.current.refreshPendingTotal())
  await flush()
  expect(wire).toHaveBeenCalledTimes(1)
  await act(async () => { settle({ data: 8 }); await Promise.all(burst) })
  expect(wire).toHaveBeenCalledTimes(2)
  expect(result.current.pendingTotal).toBe(22)
  wire.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
  await act(async () => result.current.refreshPendingTotal())
  expect(result.current).toMatchObject({ pendingTotal: null, countError: true })
})

it.each([{ site: 'b', actor: 'owner' }, { site: 'a', actor: 'new-user' }, { site: '', actor: 'owner' }])(
  'retires old reads and queued invalidations on scope change: %o', async next => {
    let settle!: (response: Reply) => void
    wire.mockImplementationOnce(() => new Promise(resolve => { settle = resolve })).mockResolvedValueOnce({ data: 6 })
    const { result, rerender } = mount()
    await flush()
    const oldRefresh = result.current.refreshPendingTotal
    const invalidation = oldRefresh()
    const [, signal] = wire.mock.calls[0]
    rerender(next)
    await flush()
    expect(signal.aborted).toBe(true)
    await act(async () => { settle({ data: 99 }); await invalidation; await oldRefresh() })
    expect(wire).toHaveBeenCalledTimes(next.site ? 2 : 1)
    expect(result.current.pendingTotal).toBe(next.site ? 6 : undefined)
  },
)