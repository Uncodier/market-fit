import { readBlobWithRetry } from '@/lib/http/read-blob-with-retry'

it('aborts a stalled second body at the original deadline, not 30 seconds after the retry', async () => {
  jest.useFakeTimers()
  try {
    const transport = fetch as jest.Mock
    transport.mockReset().mockResolvedValueOnce({ ok: false, status: 503, headers: new Headers({ 'retry-after': '5' }) })
      .mockImplementationOnce((_url, { signal }) => Promise.resolve({ ok: true, blob: () =>
        new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))) }))
    const result = expect(readBlobWithRetry('/archive', new AbortController().signal)).rejects.toThrow('timed out')
    await jest.advanceTimersByTimeAsync(29_999)
    expect(transport).toHaveBeenCalledTimes(2)
    expect(transport.mock.calls[1][1].signal.aborted).toBe(false)
    await jest.advanceTimersByTimeAsync(1)
    await result
    expect(transport.mock.calls[1][1].signal.aborted).toBe(true)
    expect(jest.getTimerCount()).toBe(0)
  } finally { jest.useRealTimers() }
})