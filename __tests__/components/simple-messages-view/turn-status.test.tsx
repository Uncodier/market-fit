import { act, renderHook } from '@testing-library/react'
import { TURN_IDLE_MS, useTurnStatus } from '@/app/components/simple-messages-view/hooks/use-turn-status'

const maybeSingle = jest.fn()
const query = { eq: jest.fn().mockReturnThis(), abortSignal: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), maybeSingle }
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: () => query, auth: { getSession: async () => ({ data: { session: { user: { id: 'user' } } } }) } }) }))
const turn = { scope: 'view', siteId: 'site', actor: 'user', instanceId: 'instance', requestId: 'original', message: 'draft', activity: 'ask' }
const tick = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms) })
beforeEach(() => { sessionStorage.clear(); jest.useFakeTimers(); jest.clearAllMocks(); maybeSingle.mockReset() })
afterEach(() => jest.useRealTimers())

it('reads only the original action after five idle minutes and accepts delayed completion after a miss', async () => {
  maybeSingle.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { status: 'completed' } })
  const { result } = renderHook(() => useTurnStatus('view', 'user', 'site', 'instance'))
  act(() => result.current.start(turn))
  await tick(TURN_IDLE_MS - 1)
  expect(result.current.guardDraft('draft', 'ask')).toBe(true)
  expect(maybeSingle).not.toHaveBeenCalled()
  await tick(1)
  expect(result.current.check?.phase).toBe('unknown')
  expect(result.current.retryForDraft('draft', 'ask')?.requestId).toBe('original')
  for (const [key, value] of Object.entries({ site_id: 'site', instance_id: 'instance', user_id: 'user', log_type: 'user_action', trusted_user_action: true, 'details->>prompt_source': 'assistant_route', 'details->>request_id': 'original' })) {
    expect(query.eq).toHaveBeenCalledWith(key, value)
  }
  await tick(TURN_IDLE_MS - 1)
  expect(maybeSingle).toHaveBeenCalledTimes(1)
  await tick(1)
  expect(result.current.check?.phase).toBe('completed')
  await tick(2 * TURN_IDLE_MS)
  expect(maybeSingle).toHaveBeenCalledTimes(2)
})

it('bounds a hanging read, preserves known running status and ignores late results on a scope change', async () => {
  let late!: (value: unknown) => void
  maybeSingle.mockImplementation(() => new Promise(resolve => { late = resolve }))
  const { result, rerender } = renderHook(({ scope }) => useTurnStatus(scope), { initialProps: { scope: 'view' } })
  act(() => result.current.start(turn, 'running'))
  await tick(TURN_IDLE_MS)
  await tick(15_000)
  expect(query.abortSignal.mock.calls[0][0].aborted).toBe(true)
  expect(result.current.check?.phase).toBe('running')
  await tick(TURN_IDLE_MS)
  expect(maybeSingle).toHaveBeenCalledTimes(2)
  rerender({ scope: 'another' })
  expect(query.abortSignal.mock.calls[1][0].aborted).toBe(true)
  await act(async () => { late({ data: { status: 'completed' } }) })
  expect(result.current.check).toBeNull()
  await tick(2 * TURN_IDLE_MS)
  expect(maybeSingle).toHaveBeenCalledTimes(2)
})

it('only progress from this turn resets the deadline; a real terminal update cancels further checks', async () => {
  maybeSingle.mockResolvedValue({ data: { status: 'running' } })
  const { result } = renderHook(() => useTurnStatus('view'))
  act(() => result.current.start(turn))
  await tick(TURN_IDLE_MS - 1)
  act(() => result.current.observe(turn.requestId, Date.now(), 'running'))
  await tick(TURN_IDLE_MS - 1)
  act(() => result.current.observe('different', Date.now(), 'completed'))
  expect(maybeSingle).not.toHaveBeenCalled()
  await tick(1)
  expect(maybeSingle).toHaveBeenCalledTimes(1)
  act(() => result.current.observe(turn.requestId, Date.now(), 'failed'))
  await tick(2 * TURN_IDLE_MS)
  expect(result.current.check?.phase).toBe('failed')
  expect(maybeSingle).toHaveBeenCalledTimes(1)
})
it('keeps a failed-run receipt neutral until the exact authenticated action has a terminal checkpoint', async () => {
  const { result } = renderHook(() => useTurnStatus('view', 'user', 'site', 'instance'))
  act(() => { result.current.start(turn); result.current.observe(turn.requestId, Date.now(), 'unconfirmed', undefined, 'original-log') })
  for (const [id, status, phase] of [['original-log', 'running', 'unconfirmed'], ['original-log', 'failed', 'unconfirmed'],
    ['other-log', 'completed', 'unconfirmed'], ['original-log', 'completed', 'completed']]) {
    maybeSingle.mockResolvedValueOnce({ data: { id, instance_id: 'instance', status } })
    expect(result.current.retryForDraft('draft', 'ask')).toBeFalsy()
    expect(result.current.guardDraft('draft', 'ask')).toBe(true)
    await tick(TURN_IDLE_MS)
    expect(query.eq).toHaveBeenCalledWith('id', 'original-log')
    expect(result.current.check?.phase).toBe(phase)
  }
  await tick(2 * TURN_IDLE_MS)
  expect(maybeSingle).toHaveBeenCalledTimes(4)
})
