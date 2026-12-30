import { act, renderHook, waitFor } from '@testing-library/react'
import { useAskEffort } from '@/app/components/simple-messages-view/hooks/use-ask-effort'

const request = jest.mocked(fetch)
const reply = (value: string | null, supported?: boolean) => ({ ok: true, json: async () => ({ reasoning_effort: value, supported }) }) as Response
const useInstance = (id: string) => useAskEffort(true, 'actor', 'site', { id, site_id: 'site' }, id)

beforeEach(() => { request.mockReset() })

it('retains the chosen draft without saving it to a different instance', async () => {
  request.mockResolvedValueOnce(reply(null))
  const { result, rerender } = renderHook(() => useAskEffort(true, 'actor', 'site'))
  await waitFor(() => expect(result.current?.value).toBe('low'))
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

it('keeps the confirmed selection on failure and verifies the next save and reload', async () => {
  request.mockResolvedValueOnce(reply('medium')).mockResolvedValueOnce({ ok: false } as Response)
    .mockResolvedValueOnce(reply('high')).mockResolvedValueOnce(reply('high'))
  const { result, unmount } = renderHook(() => useInstance('one'))
  await waitFor(() => expect(result.current?.value).toBe('medium'))
  act(() => result.current?.commit('low'))
  expect(result.current?.saving).toBe(true)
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