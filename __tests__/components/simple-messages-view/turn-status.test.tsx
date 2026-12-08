import { act, renderHook } from '@testing-library/react'
import { useTurnStatus } from '@/app/components/simple-messages-view/hooks/use-turn-status'

const maybeSingle = jest.fn()
const query = { eq: jest.fn().mockReturnThis(), abortSignal: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), maybeSingle }
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: () => query }) }))
const turn = { scope: 'view', siteId: 'site', actor: 'user', instanceId: 'instance', requestId: 'original', message: 'draft', activity: 'ask' }
beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); maybeSingle.mockReset() })
afterEach(() => jest.useRealTimers())

it('checks just the original action, stops on completion, and does not poll again', async () => {
  maybeSingle.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { status: 'completed' } })
  const { result } = renderHook(() => useTurnStatus('view'))
  await act(async () => result.current.start(turn))
  for (const [key, value] of Object.entries({ site_id: 'site', instance_id: 'instance', user_id: 'user', log_type: 'user_action', 'details->>request_id': 'original' })) {
    expect(query.eq).toHaveBeenCalledWith(key, value)
  }
  await act(async () => jest.advanceTimersByTimeAsync(20_000))
  expect(result.current.check?.phase).toBe('completed')
  expect(maybeSingle).toHaveBeenCalledTimes(2)
})

it('exits even if a read hangs forever; manual recheck is read-only and scope changes retire it', async () => {
  maybeSingle.mockImplementation(() => new Promise(() => {}))
  const { result, rerender } = renderHook(({ scope }) => useTurnStatus(scope), { initialProps: { scope: 'view' } })
  await act(async () => result.current.start(turn))
  await act(async () => jest.advanceTimersByTimeAsync(15_000))
  expect(result.current.check?.phase).toBe('unknown')
  expect(query.abortSignal.mock.calls[0][0].aborted).toBe(true)
  await act(async () => result.current.recheck())
  expect(maybeSingle).toHaveBeenCalledTimes(2)
  rerender({ scope: 'another' })
  expect(result.current.check).toBeNull()
  expect(query.abortSignal.mock.calls[1][0].aborted).toBe(true)
})

it('stops checking a running task after four reads and accepts a later terminal update only for its request', async () => {
  maybeSingle.mockResolvedValue({ data: { status: 'running' } })
  const { result } = renderHook(() => useTurnStatus('view'))
  await act(async () => result.current.start(turn))
  await act(async () => jest.advanceTimersByTimeAsync(60_000))
  expect(result.current.check?.phase).toBe('running')
  expect(maybeSingle).toHaveBeenCalledTimes(4)
  // Losing the next read cannot undo evidence that this request is already running.
  maybeSingle.mockResolvedValue({ data: null })
  await act(async () => result.current.recheck())
  await act(async () => jest.advanceTimersByTimeAsync(15_000))
  expect(result.current.check?.phase).toBe('running')
  act(() => result.current.settle('different', 'completed'))
  expect(result.current.check?.phase).toBe('running')
  act(() => result.current.settle('original', 'failed'))
  expect(result.current.check?.phase).toBe('failed')
})