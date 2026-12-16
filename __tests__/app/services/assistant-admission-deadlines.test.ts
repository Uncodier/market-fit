import { TextDecoder } from 'node:util'
import { apiClient } from '@/app/services/api-client-service'

const getSession = jest.fn()
const refreshSession = jest.fn()
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { getSession, refreshSession } }) }))

const endpoint = '/api/robots/instance/assistant'
const payload = { request_id: 'original', site_id: 'site', instance_id: 'instance', message: 'Hello' }
const session = { data: { session: { access_token: 'token', user: { id: 'actor' } } } }
const after = <T,>(ms: number, result: T) => new Promise<T>(resolve => setTimeout(() => resolve(result), ms))
const originalDecoder = globalThis.TextDecoder

function refused(status: number) {
  return { ok: false, status, headers: new Headers({ 'content-type': 'application/json',
    'x-assistant-not-started': '1', 'retry-after': '5' }),
    text: async () => JSON.stringify({ execution_started: false, error: { message: 'Not started.' } }),
  } as Response
}

function stream() {
  const frame = (type: string) => Buffer.from(`event: ${type}\ndata: {"type":"${type}","success":true}\n\n`)
  const read = jest.fn()
    .mockResolvedValueOnce({ done: false, value: frame('accepted') })
    .mockResolvedValueOnce({ done: false, value: frame('completed') })
  return { ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream' }),
    body: { getReader: () => ({ read, cancel: async () => {}, releaseLock: () => {} }) },
  } as unknown as Response
}

beforeEach(() => {
  jest.useFakeTimers()
  Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, value: TextDecoder })
  getSession.mockReset().mockResolvedValue(session)
  refreshSession.mockReset()
  jest.mocked(fetch).mockReset()
})
afterEach(() => {
  Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, value: originalDecoder })
  jest.useRealTimers()
})

it('accepts a slow pre-dispatch session and slow proxy headers without a second POST', async () => {
  getSession.mockImplementationOnce(() => after(12_000, session))
  jest.mocked(fetch).mockImplementationOnce(() => after(18_000, stream()))
  const onAccepted = jest.fn()
  const result = apiClient.post(endpoint, payload, { onAccepted })
  await jest.advanceTimersByTimeAsync(10_000)
  expect(fetch).not.toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(19_999)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(onAccepted).not.toHaveBeenCalled()
  expect(jest.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(false)
  await jest.advanceTimersByTimeAsync(1)
  await expect(result).resolves.toMatchObject({ success: true })
  expect(onAccepted).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(jest.getTimerCount()).toBe(0)
})

it('gives the one certified retry its own header wait, even after a slow refusal and recovery', async () => {
  jest.mocked(fetch).mockImplementationOnce(() => after(55_000, refused(401)))
    .mockImplementationOnce(() => after(55_000, stream()))
  refreshSession.mockImplementationOnce(() => after(12_000, session))
  const onAccepted = jest.fn()
  const result = apiClient.post(endpoint, payload, { onAccepted })
  await jest.advanceTimersByTimeAsync(71_999) // 55s refusal + 5s Retry-After + 12s same-actor refresh
  expect(fetch).toHaveBeenCalledTimes(1)
  await jest.advanceTimersByTimeAsync(55_000)
  expect(fetch).toHaveBeenCalledTimes(2)
  const calls = jest.mocked(fetch).mock.calls
  expect(calls[1][1]?.body).toBe(calls[0][1]?.body)
  expect(calls[1][1]?.signal?.aborted).toBe(false)
  expect(onAccepted).not.toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(1)
  await expect(result).resolves.toMatchObject({ success: true })
  expect(onAccepted).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(jest.getTimerCount()).toBe(0)
})

it('stops waiting at 75s for ambiguous headers without retrying', async () => {
  jest.mocked(fetch).mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
    const signal = init!.signal!
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))
  const result = apiClient.post(endpoint, payload)
  await jest.advanceTimersByTimeAsync(74_999)
  expect(jest.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(false)
  await jest.advanceTimersByTimeAsync(1)
  await expect(result).resolves.toMatchObject({ success: false, retryable: false,
    error: { code: 'ASSISTANT_CONNECTION_UNCONFIRMED' } })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('a late same-actor recovery read cannot rotate the session or submit after its deadline', async () => {
  getSession.mockResolvedValueOnce(session).mockImplementationOnce(() => after(31_000, session))
  jest.mocked(fetch).mockResolvedValueOnce(refused(401))
  const result = apiClient.post(endpoint, payload)
  await jest.advanceTimersByTimeAsync(35_000)
  await expect(result).resolves.toMatchObject({ status: 401, execution_started: false })
  await jest.runAllTimersAsync()
  expect(refreshSession).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
})