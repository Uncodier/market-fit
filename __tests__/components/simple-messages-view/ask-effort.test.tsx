import { act, renderHook, waitFor } from '@testing-library/react'
import { useAskEffort } from '@/app/components/simple-messages-view/hooks/use-ask-effort'

const request = jest.mocked(fetch)
const reply = (value: string | null, supported?: boolean) => ({ ok: true, json: async () => ({ reasoning_effort: value, supported }) }) as Response
const useInstance = (id: string) => useAskEffort(true, 'actor', 'site', { id, site_id: 'site' }, id)

beforeEach(() => { request.mockReset() })

it('loads level 2 and persists level 10 only on a Brain route', async () => {
  const brain = (value: string | null) => ({ ok: true, json: async () => ({ reasoning_effort: value, brain: true }) }) as Response
  request.mockResolvedValueOnce(brain(null)).mockResolvedValueOnce(reply('astra-max')).mockResolvedValueOnce(brain('astra-max'))
  const first = renderHook(() => useInstance('one'))
  await waitFor(() => expect(first.result.current?.value).toBe('medium'))
  act(() => first.result.current?.commit('astra-max'))
  await waitFor(() => expect(first.result.current?.value).toBe('astra-max'))
  expect(request.mock.calls[1][1]?.body).toBe(JSON.stringify({ reasoning_effort: 'astra-max' }))
  first.unmount()
  const again = renderHook(() => useInstance('one'))
  await waitFor(() => expect(again.result.current?.value).toBe('astra-max'))
})

it('keeps a fixed OpenRouter pin on its three supported choices without writing a new preference', async () => {
  request.mockResolvedValueOnce({ ok: true, json: async () => ({ reasoning_effort: 'astra-max', brain: false, supported: true }) } as Response)
  const { result } = renderHook(() => useInstance('one'))
  await waitFor(() => expect(result.current?.value).toBe('high'))
  expect(result.current?.brain).toBe(false)
  act(() => result.current?.commit('astra-max'))
  expect(request).toHaveBeenCalledTimes(1)
})

it('retains the chosen draft without saving it to a different instance', async () => {
  request.mockResolvedValueOnce(reply(null))
  const { result, rerender } = renderHook(() => useAskEffort(true, 'actor', 'site'))
  await waitFor(() => expect(result.current?.value).toBe('medium'))
  act(() => result.current?.commit('high'))
  rerender()
  expect(result.current?.value).toBe('high')
  expect(request).toHaveBeenCalledTimes(1)
})

it('rejects stale reads and stream capability updates, even after returning to the same conversation', async () => {
  let resolve!: (response: Response) => void
  request.mockReturnValueOnce(new Promise(done => { resolve = done })).mockResolvedValueOnce(reply('medium', true))
    .mockResolvedValueOnce(reply('high'))
  const { result, rerender } = renderHook(useInstance, { initialProps: 'one' })
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
  rerender('two')
  expect(result.current).toBeUndefined()
  await waitFor(() => expect(result.current?.value).toBe('medium'))
  const stale = result.current!
  rerender('one')
  await waitFor(() => expect(result.current?.value).toBe('high'))
  await act(async () => { resolve(reply('low')); stale.reportSupport(false); stale.commit('low') })
  expect(result.current?.value).toBe('high')
  expect(result.current?.supported).toBeUndefined()
  act(() => result.current?.reportSupport(false))
  act(() => result.current?.commit('medium'))
  expect(result.current?.supported).toBe(false)
  expect(request).toHaveBeenCalledTimes(3)
})

it('refreshes initial tools support from the admitted response without losing the preference', async () => {
  request.mockResolvedValueOnce(reply('medium', false)).mockResolvedValueOnce(reply('high'))
  const { result } = renderHook(() => useInstance('one'))
  await waitFor(() => expect(result.current?.supported).toBe(false))
  act(() => result.current?.commit('high'))
  expect(request).toHaveBeenCalledTimes(1)
  act(() => result.current?.reportSupport(true))
  expect(result.current?.value).toBe('medium')
  act(() => result.current?.commit('high'))
  await waitFor(() => expect(result.current?.value).toBe('high'))
  expect(result.current?.supported).toBe(true)
})

it('shows the last choice immediately, coalesces rapid changes and rolls back only the failed final write', async () => {
  let first!: (response: Response) => void
  let last!: (response: Response) => void
  request.mockResolvedValueOnce(reply('medium')).mockReturnValueOnce(new Promise(done => { first = done }))
    .mockReturnValueOnce(new Promise(done => { last = done }))
  const { result } = renderHook(() => useInstance('one'))
  await waitFor(() => expect(result.current?.value).toBe('medium'))
  act(() => result.current?.commit('astra-low'))
  expect(result.current?.value).toBe('astra-low')
  act(() => { result.current?.commit('astra-high'); result.current?.commit('astra-max') })
  expect(result.current?.value).toBe('astra-max')
  expect(request).toHaveBeenCalledTimes(2)
  await act(async () => first(reply('astra-low')))
  expect(result.current?.value).toBe('astra-max')
  expect(request.mock.calls[2][1]?.body).toBe(JSON.stringify({ reasoning_effort: 'astra-max' }))
  await act(async () => last({ ok: false } as Response))
  expect(result.current).toMatchObject({ value: 'astra-low', failed: true })
})

it('does not roll back a newer selection when an earlier write fails', async () => {
  let finish!: (response: Response) => void
  request.mockResolvedValueOnce(reply('medium')).mockReturnValueOnce(new Promise(done => { finish = done }))
    .mockResolvedValueOnce(reply('astra-xhigh'))
  const { result } = renderHook(() => useInstance('one'))
  await waitFor(() => expect(result.current?.value).toBe('medium'))
  act(() => result.current?.commit('high'))
  act(() => result.current?.commit('astra-xhigh'))
  await act(async () => finish({ ok: false } as Response))
  expect(result.current).toMatchObject({ value: 'astra-xhigh', failed: false })
  expect(request).toHaveBeenCalledTimes(3)
})

it('keeps the confirmed selection on failure and verifies the next save and reload', async () => {
  request.mockResolvedValueOnce(reply('medium')).mockResolvedValueOnce({ ok: false } as Response)
    .mockResolvedValueOnce(reply('high')).mockResolvedValueOnce(reply('high'))
  const { result, unmount } = renderHook(() => useInstance('one'))
  await waitFor(() => expect(result.current?.value).toBe('medium'))
  act(() => result.current?.commit('low'))
  expect(result.current?.value).toBe('low')
  expect(result.current).not.toHaveProperty('saving')
  await waitFor(() => expect(result.current?.failed).toBe(true))
  expect(result.current?.value).toBe('medium')
  act(() => result.current?.commit('high'))
  await waitFor(() => expect(result.current?.value).toBe('high'))
  expect(request).toHaveBeenLastCalledWith('/api/robots/instance/effort?site_id=site&user_id=actor&instance_id=one',
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ reasoning_effort: 'high' }) }))
  unmount()
  const again = renderHook(() => useInstance('one'))
  await waitFor(() => expect(again.result.current?.value).toBe('high'))
})

it('does not read from blocked hosts, a different owner, site or demo', async () => {
  renderHook(() => useAskEffort(false, 'actor', 'site'))
  renderHook(() => useAskEffort(true, 'actor', 'demo-test'))
  renderHook(() => useAskEffort(true, 'actor', 'site', { id: 'one', site_id: 'other' }))
  renderHook(() => useAskEffort(true, 'actor', 'site', { id: 'one', site_id: 'site', user_id: 'other' }))
  await act(async () => {})
  expect(request).not.toHaveBeenCalled()
})