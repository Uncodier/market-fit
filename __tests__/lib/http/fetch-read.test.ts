import { fetchRead } from '@/lib/http/fetch-read'

describe('interactive GET transport', () => {
  const transport = fetch as jest.Mock
  beforeEach(() => { jest.useFakeTimers(); transport.mockReset() })
  afterEach(() => { jest.useRealTimers() })

  it('accepts a successful 45-second response as the first and only attempt', async () => {
    const response = { ok: true, status: 200 }
    transport.mockImplementation((_url, { signal }) => new Promise((resolve, reject) => {
      setTimeout(() => resolve(response), 45_000)
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }))
    const result = fetchRead('/api/slow')
    await jest.advanceTimersByTimeAsync(45_000)
    await expect(result).resolves.toBe(response)
    expect(transport).toHaveBeenCalledTimes(1)
  })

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

  it('bounds a slow body even with a parent signal on browsers without native signal composition', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'any')
    Object.defineProperty(AbortSignal, 'any', { configurable: true, value: undefined })
    try {
      const parent = new AbortController()
      transport.mockResolvedValue({ ok: true, status: 200 })
      await fetchRead('/api/slow-body', { signal: parent.signal }, 100)
      const signal = transport.mock.calls[0][1].signal
      expect(signal.aborted).toBe(false)
      await jest.advanceTimersByTimeAsync(100)
      expect(signal.aborted).toBe(true)
      expect(parent.signal.aborted).toBe(false)
      expect(transport).toHaveBeenCalledTimes(1)
    } finally {
      if (descriptor) Object.defineProperty(AbortSignal, 'any', descriptor)
      else Reflect.deleteProperty(AbortSignal, 'any')
    }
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