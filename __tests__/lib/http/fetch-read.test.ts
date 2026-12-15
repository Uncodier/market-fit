import { fetchRead } from '@/lib/http/fetch-read'

describe('interactive GET transport', () => {
  const transport = fetch as jest.Mock
  beforeEach(() => { jest.useFakeTimers(); transport.mockReset() })
  afterEach(() => { jest.useRealTimers() })

  it('makes at most one retry and preserves the final error response for the module', async () => {
    const response = { ok: false, status: 503, headers: new Headers() }
    transport.mockResolvedValue(response)
    const read = fetchRead('/api/example', { credentials: 'same-origin', cache: 'no-store' })
    await jest.runAllTimersAsync()
    await expect(read).resolves.toBe(response)
    expect(transport).toHaveBeenCalledTimes(2)
    expect(transport.mock.calls[1]).toEqual(transport.mock.calls[0])
  })

  it('does not wait out or ignore a long provider cooldown', async () => {
    const response = { status: 429, headers: new Headers({ 'Retry-After': '60' }) }
    transport.mockResolvedValue(response)
    expect(await fetchRead('/api/example')).toBe(response)
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('never repeats a read after its view retires during backoff', async () => {
    const controller = new AbortController()
    transport.mockRejectedValue(new TypeError('Network error'))
    const read = expect(fetchRead('/api/example', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    await jest.advanceTimersByTimeAsync(0)
    controller.abort()
    await jest.runAllTimersAsync()
    await read
    expect(transport).toHaveBeenCalledTimes(1)
  })
})