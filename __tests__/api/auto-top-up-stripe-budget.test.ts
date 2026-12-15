/** @jest-environment node */
import { createWorkerStripe, retryWorkerStripeRead } from '@/app/api/stripe/auto-top-up/worker/stripe-budget'

const transport = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
const stripe = () => createWorkerStripe('sk_test_synthetic', Date.now() + 30_000, transport)
const unavailable = () => new Response('{"error":{"type":"api_error"}}', { status: 503, headers: { 'Retry-After': '2' } })

beforeEach(() => { transport.mockReset() })
afterEach(() => { jest.useRealTimers() })

it('honors Retry-After for Stripe reads and recovers within the worker budget', async () => {
  jest.useFakeTimers()
  const read = jest.fn().mockRejectedValueOnce({ statusCode: 503, headers: { 'retry-after': '2' } }).mockResolvedValueOnce('ok')
  const result = retryWorkerStripeRead(read, Date.now() + 5_000)
  await jest.advanceTimersByTimeAsync(1_999)
  expect(read).toHaveBeenCalledTimes(1)
  await jest.advanceTimersByTimeAsync(1)
  await expect(result).resolves.toBe('ok')
  expect(read).toHaveBeenCalledTimes(2)
})

it('does not sleep or send a second reconciliation read beyond the deadline', async () => {
  const client = stripe()
  transport.mockImplementationOnce(async () => unavailable())
  await expect(retryWorkerStripeRead(() => client.paymentIntents.retrieve('pi_test'), Date.now() + 1_000))
    .rejects.toMatchObject({ statusCode: 503 })
  expect(transport).toHaveBeenCalledTimes(1)
})

it('never replays a charge on a socket reset, even inside the SDK', async () => {
  transport.mockRejectedValue(Object.assign(new Error('Socket closed'), { code: 'ECONNRESET' }))
  await expect(stripe().paymentIntents.create({ amount: 2000, currency: 'usd' }, { idempotencyKey: 'original-attempt' }))
    .rejects.toMatchObject({ type: 'StripeConnectionError' })
  expect(transport).toHaveBeenCalledTimes(1)
})

it('does not send Stripe traffic after the transport deadline', async () => {
  const client = createWorkerStripe('sk_test_synthetic', Date.now(), transport)
  await expect(client.paymentIntents.retrieve('pi_test')).rejects.toMatchObject({ type: 'StripeConnectionError' })
  expect(transport).not.toHaveBeenCalled()
})

it('aborts a stalled body when the transport deadline expires', async () => {
  const client = createWorkerStripe('sk_test_synthetic', Date.now() + 100, transport)
  transport.mockImplementation(async (_url, init) => ({ status: 200, headers: new Headers(),
    text: () => new Promise<string>((_resolve, reject) => {
      const signal = init!.signal!
      if (signal.aborted) reject(signal.reason)
      else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }),
  }) as Response)
  await expect(client.paymentIntents.retrieve('pi_test')).rejects.toMatchObject({ type: 'StripeConnectionError' })
  expect(transport).toHaveBeenCalledTimes(1)
})