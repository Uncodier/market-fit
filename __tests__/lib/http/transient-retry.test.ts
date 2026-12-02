import { parseRetryAfter, retryTransient } from '@/lib/http/transient-retry'

beforeEach(() => {
  jest.useFakeTimers()
  jest.spyOn(Math, 'random').mockReturnValue(0.5)
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

it('uses one initial attempt and three exponentially spaced retries', async () => {
  const start = Date.now()
  const attempts: number[] = []
  const failure = new Error('Unavailable')
  const result = retryTransient(async () => { attempts.push(Date.now() - start); throw failure }, { shouldRetry: () => true })
  const expected = expect(result).rejects.toBe(failure)
  await jest.runAllTimersAsync()
  await expected
  expect(attempts).toEqual([0, 250, 750, 1750])
})

it('does not retry a terminal error or retry early against a long Retry-After', async () => {
  const operation = jest.fn().mockRejectedValue(new Error('Unavailable'))
  await expect(retryTransient(operation, { shouldRetry: () => false })).rejects.toThrow('Unavailable')
  await expect(retryTransient(operation, {
    shouldRetry: () => true, retryAfter: () => parseRetryAfter('30'),
  })).rejects.toThrow('Unavailable')
  expect(operation).toHaveBeenCalledTimes(2)
})

it('honors Retry-After and cancels pending backoff when the caller retires', async () => {
  const signal = new AbortController()
  const operation = jest.fn().mockRejectedValue(new Error('Rate limit'))
  const result = retryTransient(operation, {
    signal: signal.signal, shouldRetry: () => true, retryAfter: () => parseRetryAfter('2'),
  })
  const expected = expect(result).rejects.toMatchObject({ name: 'AbortError' })
  await jest.advanceTimersByTimeAsync(1999)
  expect(operation).toHaveBeenCalledTimes(1)
  signal.abort()
  await jest.runAllTimersAsync()
  await expected
  expect(operation).toHaveBeenCalledTimes(1)
})

it('waits for the server-directed delay before retrying', async () => {
  const operation = jest.fn().mockRejectedValueOnce(new Error('Rate limit')).mockResolvedValueOnce('ok')
  const result = retryTransient(operation, { shouldRetry: () => true, retryAfter: () => parseRetryAfter('2') })
  await jest.advanceTimersByTimeAsync(1999)
  expect(operation).toHaveBeenCalledTimes(1)
  await jest.advanceTimersByTimeAsync(1)
  await expect(result).resolves.toBe('ok')
  expect(operation).toHaveBeenCalledTimes(2)
})