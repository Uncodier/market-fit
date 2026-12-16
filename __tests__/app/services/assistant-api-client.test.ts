const getSession = jest.fn()
const refreshSession = jest.fn()
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { getSession, refreshSession } }) }))

function jsonResponse() {
  return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{"success":true}' }
}

beforeEach(() => {
  jest.resetModules()
  jest.clearAllMocks()
  getSession.mockResolvedValue({ data: { session: { access_token: 'test-token' } } })
  ;(fetch as jest.Mock).mockResolvedValue(jsonResponse())
})

it('uses the existing same-origin assistant proxy even with a localhost API configured', async () => {
  const previous = process.env.NEXT_PUBLIC_API_SERVER_URL
  process.env.NEXT_PUBLIC_API_SERVER_URL = 'http://localhost:3001'
  try {
    const { apiClient } = await import('@/app/services/api-client-service')
    await apiClient.post('/api/robots/instance/assistant', { site_id: 'site' })
    expect(fetch).toHaveBeenCalledWith('/api/robots/instance/assistant', expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
    }))
    await apiClient.post('/api/workflow/promptRobot', {})
    expect(fetch).toHaveBeenLastCalledWith('http://localhost:3001/api/workflow/promptRobot', expect.anything())
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_API_SERVER_URL
    else process.env.NEXT_PUBLIC_API_SERVER_URL = previous
  }
})

it('bounds stalled auth and returns a visible failure without issuing a request', async () => {
  jest.useFakeTimers()
  try {
    let finish!: () => void
    getSession.mockImplementation(() => new Promise(resolve => { finish = () => resolve({ data: { session: { access_token: 'late' } } }) }))
    const { apiClient } = await import('@/app/services/api-client-service')
    const pending = apiClient.post('/api/robots/instance/assistant', {})
    await jest.advanceTimersByTimeAsync(30_000)
    await expect(pending).resolves.toMatchObject({ success: false, retryable: false, error: { message: expect.stringContaining('session timed out') } })
    finish()
    await jest.runAllTimersAsync()
    expect(getSession).toHaveBeenCalledTimes(1)
    expect(fetch).not.toHaveBeenCalled()
  } finally { jest.useRealTimers() }
})

it('never retries an ambiguous assistant network failure', async () => {
  ;(fetch as jest.Mock).mockRejectedValue(new TypeError('Failed to fetch'))
  const { apiClient } = await import('@/app/services/api-client-service')
  getSession.mockResolvedValue({ data: { session: { access_token: 'token', user: { id: 'a' } } } })
  await expect(apiClient.post('/api/robots/instance/assistant', { request_id: 'turn' })).resolves.toMatchObject({ success: false, retryable: false,
    error: { code: 'ASSISTANT_CONNECTION_UNCONFIRMED' } })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('recovers a transient local session lookup before making a single POST', async () => {
  jest.useFakeTimers()
  try {
    getSession.mockResolvedValueOnce({ data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 0 } })
    const { apiClient } = await import('@/app/services/api-client-service')
    const pending = apiClient.post('/api/robots/instance/assistant', { request_id: 'turn' })
    await jest.runAllTimersAsync()
    await pending
    expect(getSession).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenCalledTimes(1)
  } finally { jest.useRealTimers() }
})

it.each(['same', 'changed', 'expired', 'retired', 'refused-again', 'upstream-401'] as const)(
  'allows at most one same-actor retry of a locally refused turn: %s', async scenario => {
    jest.useFakeTimers()
    try {
      const session = (id: string, token: string) => ({ data: { session: { user: { id }, access_token: token } } })
      getSession.mockResolvedValue(session('a', 'old'))
      refreshSession.mockResolvedValue(scenario === 'expired' ? { data: { session: null }, error: new Error('expired') }
        : session(scenario === 'changed' ? 'b' : 'a', 'new'))
      const refusal = { ok: false, status: 401, headers: new Headers({ 'content-type': 'application/json',
        ...(scenario === 'upstream-401' ? {} : { 'x-assistant-not-started': '1' }) }),
        text: async () => JSON.stringify({ success: false, error: { message: 'Session required' } }) }
      const tokens: string[] = []
      jest.mocked(fetch).mockImplementation(async (_url, init) => {
        tokens.push((init?.headers as Record<string, string>).Authorization)
        return (tokens.length === 1 || scenario === 'refused-again' ? refusal : { ...jsonResponse(), status: 202 }) as Response
      })
      const { apiClient } = await import('@/app/services/api-client-service')
      const pending = apiClient.post('/api/robots/instance/assistant', { request_id: 'turn' }, {
        canSend: () => !(scenario === 'retired' && tokens.length > 0),
      })
      await jest.runAllTimersAsync()
      const result = await pending
      expect(result.status).toBe(scenario === 'same' ? 202 : 401)
      expect(tokens).toEqual(['same', 'refused-again'].includes(scenario) ? ['Bearer old', 'Bearer new'] : ['Bearer old'])
      expect(refreshSession).toHaveBeenCalledTimes(['upstream-401', 'retired'].includes(scenario) ? 0 : 1)
      if (tokens.length === 2) expect(jest.mocked(fetch).mock.calls[1][1]?.body).toBe(jest.mocked(fetch).mock.calls[0][1]?.body)
    } finally { jest.useRealTimers() }
  },
)

it.each([
  [409, 'ASSISTANT_EXECUTION_BUSY'],
  [503, 'ASSISTANT_CAPACITY_FULL'],
  [503, 'ASSISTANT_ADMISSION_UNAVAILABLE'],
])('preserves the admission error contract for HTTP %s / %s', async (status, code) => {
  const error = { code, message: 'The request was not admitted.' }
  ;(fetch as jest.Mock).mockResolvedValue({
    ok: false, status, headers: { get: () => 'application/json' },
    text: async () => JSON.stringify({ success: false, error, execution_started: false }),
  })
  const { apiClient } = await import('@/app/services/api-client-service')
  await expect(apiClient.post('/api/robots/instance/assistant', {})).resolves.toMatchObject({
    success: false, status, error, execution_started: false,
  })
})

it.each([false, true, 'false', undefined])('preserves only boolean execution_started values: %s', async execution_started => {
  const { handleApiResponse } = await import('@/app/services/api-client-response')
  const response = {
    ...jsonResponse(),
    text: async () => JSON.stringify({ success: false, error: { code: 'ASSISTANT_CAPACITY_FULL', message: 'Full' }, execution_started }),
  }
  const result = await handleApiResponse(response as unknown as Response)
  expect(result.execution_started).toBe(typeof execution_started === 'boolean' ? execution_started : undefined)
})

it.each([['5', 2], ['60', 1]] as const)('uses one bounded retry budget for pre-dispatch capacity refusal (Retry-After %s)', async (delay, attempts) => {
  jest.useFakeTimers()
  try {
    getSession.mockResolvedValue({ data: { session: { access_token: 'token', user: { id: 'a' } } } })
    jest.mocked(fetch).mockResolvedValue({ ok: false, status: 503, headers: new Headers({ 'content-type': 'application/json',
      'x-assistant-not-started': '1', 'retry-after': delay }), text: async () => '{"error":"Busy"}' } as Response)
    const { apiClient } = await import('@/app/services/api-client-service')
    const pending = apiClient.post('/api/robots/instance/assistant', { request_id: 'turn' })
    await jest.advanceTimersByTimeAsync(4999)
    expect(fetch).toHaveBeenCalledTimes(1)
    await jest.runAllTimersAsync()
    expect((await pending).status).toBe(503)
    expect(fetch).toHaveBeenCalledTimes(attempts)
    expect(refreshSession).not.toHaveBeenCalled()
  } finally { jest.useRealTimers() }
})