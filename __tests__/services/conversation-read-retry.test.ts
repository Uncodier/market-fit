import { executeConversationQuery } from '@/app/services/conversations/conversation-read-error'

type QueryResult = { data: null; error: unknown; count?: number; status?: number }
function mockRead(attempt: () => Promise<QueryResult>): PromiseLike<QueryResult> {
  return { then: (resolve, reject) => attempt().then(resolve, reject) }
}

afterEach(() => jest.useRealTimers())

it('retries the failing read without stacking SDK retries and preserves count metadata', async () => {
  jest.useFakeTimers()
  const success = { data: null, error: null, count: 6, status: 200 }
  const attempt = jest.fn().mockResolvedValueOnce({ data: null, error: { code: '57014' }, status: 400 })
    .mockResolvedValueOnce({ data: null, error: { code: 'PGRST002' }, status: 503 }).mockResolvedValueOnce(success)
  const query = { ...mockRead(attempt), retry: jest.fn().mockReturnThis() }
  const result = executeConversationQuery(query)
  await jest.runAllTimersAsync()
  await expect(result).resolves.toBe(success)
  expect(query.retry).toHaveBeenCalledWith(false)
  expect(attempt).toHaveBeenCalledTimes(3)
})

it('does not retry a workspace access denial', async () => {
  const read = jest.fn().mockResolvedValue({ data: null, error: { code: '42501' }, status: 403 })
  const query = mockRead(read)
  await expect(executeConversationQuery(query)).rejects.toMatchObject({ status: 403 })
  expect(read).toHaveBeenCalledTimes(1)
})