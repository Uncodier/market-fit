import {
  isRetryableApiFailure,
  persistUserActionLog,
  markRobotInstanceError,
  markRobotInstanceErrorIfUnanswered,
  postWithRetry,
  collapseDuplicateUserActions,
  hasAgentResponseForMessage,
} from '@/app/components/simple-messages-view/hooks/send-message-reliability'

const fromMock = jest.fn()
const getUserMock = jest.fn()

jest.mock('../../../lib/supabase/client', () => ({
  createClient: () => ({
    from: (...args: unknown[]) => fromMock(...args),
    auth: { getUser: getUserMock },
  }),
}))

const postMock = jest.fn()
jest.mock('../../../app/services/api-client-service', () => ({
  apiClient: {
    post: (...args: unknown[]) => postMock(...args),
  },
}))

function createChain(result: { data?: any; error?: any } = {}) {
  const chain: any = {}
  chain.select = jest.fn().mockReturnValue(chain)
  chain.eq = jest.fn().mockReturnValue(chain)
  chain.gte = jest.fn().mockReturnValue(chain)
  chain.gt = jest.fn().mockReturnValue(chain)
  chain.lt = jest.fn().mockReturnValue(chain)
  chain.or = jest.fn().mockReturnValue(chain)
  chain.in = jest.fn().mockReturnValue(chain)
  chain.order = jest.fn().mockReturnValue(chain)
  chain.limit = jest.fn().mockResolvedValue(result)
  chain.insert = jest.fn().mockReturnValue(chain)
  chain.update = jest.fn().mockReturnValue(chain)
  chain.single = jest.fn().mockResolvedValue(result)
  chain.then = (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject)
  return chain
}

function mockAlreadyAnswered() {
  fromMock
    .mockReturnValueOnce(createChain({
      data: [{ id: 'user-1', instance_id: 'inst-1', created_at: '2026-08-31T17:10:00.000Z' }],
      error: null,
    }))
    .mockReturnValueOnce(createChain({ data: [], error: null }))
    .mockReturnValueOnce(createChain({
      data: [{ id: 'agent-1', instance_id: 'inst-1', created_at: '2026-08-31T17:10:01.000Z', log_type: 'agent_action', message: 'Answer' }],
      error: null,
    }))
}

function mockUnanswered() {
  fromMock.mockReturnValue(createChain({ data: [], error: null }))
}

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  })
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  })
}

describe('isRetryableApiFailure', () => {
  it('retries network errors and 502/503/504', () => {
    expect(isRetryableApiFailure({ success: false })).toBe(true)
    expect(isRetryableApiFailure({ success: false, status: 502 })).toBe(true)
    expect(isRetryableApiFailure({ success: false, status: 503 })).toBe(true)
    expect(isRetryableApiFailure({ success: false, status: 500 })).toBe(true)
  })

  it('does not retry success or client errors', () => {
    expect(isRetryableApiFailure({ success: true, status: 200 })).toBe(false)
    expect(isRetryableApiFailure({ success: false, status: 400 })).toBe(false)
    expect(isRetryableApiFailure({ success: false, status: 401 })).toBe(false)
    expect(isRetryableApiFailure({ success: false, status: 404 })).toBe(false)
  })
})

describe('collapseDuplicateUserActions', () => {
  it('collapses consecutive user_action rows with the same message within 2 minutes', () => {
    const logs = [
      { id: '1', log_type: 'user_action', message: 'hello', created_at: '2026-08-31T17:10:00.000Z' },
      { id: '2', log_type: 'user_action', message: 'hello', created_at: '2026-08-31T17:10:20.000Z' },
      { id: '3', log_type: 'agent_action', message: 'hi', created_at: '2026-08-31T17:10:30.000Z' },
    ]
    const result = collapseDuplicateUserActions(logs)
    expect(result.map((log) => log.id)).toEqual(['1', '3'])
  })

  it('keeps the same text when the rows are far apart', () => {
    const logs = [
      { id: '1', log_type: 'user_action', message: 'hello', created_at: '2026-08-31T17:10:00.000Z' },
      { id: '2', log_type: 'user_action', message: 'hello', created_at: '2026-08-31T17:20:00.000Z' },
    ]
    const result = collapseDuplicateUserActions(logs)
    expect(result.map((log) => log.id)).toEqual(['1', '2'])
  })
})

describe('persistUserActionLog', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('reuses only the exact request, without rewriting a historical row', async () => {
    fromMock.mockReturnValue(createChain({ data: [{ id: 'existing-1' }], error: null }))

    const result = await persistUserActionLog({
      instanceId: 'inst-1',
      siteId: 'site-1',
      userId: 'user-1',
      message: 'hello',
      requestId: 'req-1',
    })

    expect(result).toEqual({ id: 'existing-1' })
    expect(fromMock.mock.results[0].value.eq).toHaveBeenCalledWith('details->>request_id', 'req-1')
    expect(fromMock.mock.results[0].value.update).not.toHaveBeenCalled()
  })

  it('inserts the user message when none exists', async () => {
    const lookup = createChain({ data: [], error: null })
    const insert = createChain({ data: { id: 'new-1' }, error: null })
    fromMock.mockReturnValueOnce(lookup).mockReturnValueOnce(insert)

    const result = await persistUserActionLog({
      instanceId: 'inst-1',
      siteId: 'site-1',
      userId: 'user-1',
      message: 'hello',
      requestId: 'req-1',
    })

    expect(result).toEqual({ id: 'new-1' })
    expect(insert.insert).toHaveBeenCalledWith(
      [expect.objectContaining({
        log_type: 'user_action',
        message: 'hello',
        instance_id: 'inst-1',
        details: expect.objectContaining({
          client_persisted: true,
          request_id: 'req-1',
          status: 'running',
          request_type: 'ask',
        }),
      })]
    )
  })

  it('returns null when insert fails', async () => {
    const lookup = createChain({ data: [], error: null })
    const insert = createChain({ data: null, error: { message: 'rls' } })
    fromMock.mockReturnValueOnce(lookup).mockReturnValueOnce(insert)

    const result = await persistUserActionLog({
      instanceId: 'inst-1',
      siteId: 'site-1',
      message: 'hello',
      requestId: 'req-1',
    })

    expect(result).toBeNull()
  })
})

describe('hasAgentResponseForMessage', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('is true when an agent_action exists after the user message', async () => {
    mockAlreadyAnswered()
    await expect(hasAgentResponseForMessage({
      instanceId: 'inst-1',
      message: 'hello',
      requestId: 'req-1',
    })).resolves.toBe(true)
  })

  it('is false when the user message has no later response', async () => {
    mockUnanswered()
    await expect(hasAgentResponseForMessage({
      instanceId: 'inst-1',
      message: 'hello',
      requestId: 'req-1',
    })).resolves.toBe(false)
  })

  it('does not treat a system acknowledgement as an agent response', async () => {
    const userQuery = createChain({
      data: [{ id: 'user-1', instance_id: 'inst-1', created_at: '2026-08-31T17:10:00.000Z' }],
      error: null,
    })
    const responseQuery = createChain({ data: [], error: null })
    fromMock.mockReturnValueOnce(userQuery).mockReturnValueOnce(createChain({ data: [] })).mockReturnValueOnce(responseQuery)

    await expect(hasAgentResponseForMessage({
      instanceId: 'inst-1',
      message: 'hello',
      requestId: 'req-1',
    })).resolves.toBe(false)

    expect(userQuery.eq).toHaveBeenCalledWith('details->>request_id', 'req-1')
    expect(userQuery.order).toHaveBeenCalledWith('created_at', { ascending: false })
    expect(responseQuery.eq).toHaveBeenCalledWith('log_type', 'agent_action')
    expect(responseQuery.or).toHaveBeenCalledWith('details->>streaming.is.null,details->>streaming.eq.false')
  })
})

describe('markRobotInstanceError', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('updates remote_instances to error', async () => {
    const update = createChain({ error: null })
    const insert = createChain({ error: null })
    fromMock.mockReturnValueOnce(update).mockReturnValueOnce(insert)

    const ok = await markRobotInstanceError({
      instanceId: 'inst-1',
      siteId: 'site-1',
      errorMessage: 'timeout',
    })

    expect(ok).toBe(true)
    expect(update.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error' })
    )
    expect(insert.insert).toHaveBeenCalledWith(
      [expect.objectContaining({ log_type: 'error', instance_id: 'inst-1' })]
    )
  })
})

describe('markRobotInstanceErrorIfUnanswered', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('does not write an error log when the agent already replied', async () => {
    mockAlreadyAnswered()

    const ok = await markRobotInstanceErrorIfUnanswered({
      instanceId: 'inst-1',
      siteId: 'site-1',
      errorMessage: 'Network error',
      message: 'hello',
      requestId: 'req-1',
    })

    expect(ok).toBe(false)
    expect(fromMock).toHaveBeenCalledTimes(3)
  })
})

describe('postWithRetry', () => {
  beforeEach(() => {
    fromMock.mockReset()
    postMock.mockReset()
    jest.useFakeTimers()
    setDocumentHidden(false)
  })

  afterEach(() => {
    jest.useRealTimers()
    setDocumentHidden(false)
  })

  it.each(['/api/workflow/promptRobot', '/api/workflow/startRobot'] as const)('does not replay an unconfirmed %s', async endpoint => {
    postMock.mockReset().mockResolvedValue({ success: false, status: 503, error: { message: 'unavailable' } })
    const pending = postWithRetry(endpoint, { message: 'hi' })
    await jest.runAllTimersAsync()
    await expect(pending).resolves.toMatchObject({ success: false, error: { code: 'ROBOT_DISPATCH_UNCONFIRMED' } })
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('does not retry a 400', async () => {
    postMock.mockResolvedValueOnce({ success: false, status: 400, error: { message: 'bad' } })

    const result = await postWithRetry('/api/robots/instance/assistant', { message: 'hi' })

    expect(result.success).toBe(false)
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    { status: 409, error: { code: 'ASSISTANT_EXECUTION_BUSY', message: 'Busy' }, execution_started: false },
    { status: 503, error: { code: 'ASSISTANT_CAPACITY_FULL', message: 'Full' }, execution_started: false },
    { status: 503, error: { code: 'ASSISTANT_ADMISSION_UNAVAILABLE', message: 'Unavailable' }, execution_started: false },
    { status: 409, error: { message: 'This assistant execution is already in progress' } },
    { status: 503, error: { message: 'Assistant capacity is temporarily full' } },
    { status: 500, error: { message: 'Start outcome unknown' } },
    { status: 503, error: { message: 'Unlabeled upstream failure' } },
    { status: 502, error: { message: 'Bad gateway' } },
    { status: 504, error: { message: 'Gateway timeout' } },
    { status: 200, error: { code: 'ASSISTANT_STREAM_INTERRUPTED', message: 'Interrupted' }, retryable: false },
    { status: 200, error: { code: 'ASSISTANT_STREAM_IDLE', message: 'Quiet connection' }, retryable: false },
    { status: 200, error: { code: 'ASSISTANT_STREAM_INCOMPLETE', message: 'Incomplete' }, retryable: false },
    { error: { message: 'The connection timed out' }, retryable: false },
  ])('does not replay or infer completion for admission/ambiguous failure %j', async failure => {
    postMock.mockReset().mockResolvedValue({ success: false, ...failure })
    fromMock.mockClear()
    const pending = postWithRetry('/api/robots/instance/assistant', { message: 'hello' }, {
      instanceId: 'instance', message: 'hello', requestId: 'current-request',
    })
    await jest.runAllTimersAsync()
    await expect(pending).resolves.toMatchObject({ success: false, ...failure, retryable: false })
    expect(postMock).toHaveBeenCalledTimes(1)
    expect(fromMock).not.toHaveBeenCalled()
  })

  it('cannot turn a bad gateway into a new execution', async () => {
    postMock.mockResolvedValue({ success: false, status: 502, error: { message: 'bad gateway' } })

    const pending = postWithRetry('/api/workflow/promptRobot', { message: 'hi' })
    await jest.runAllTimersAsync()
    const result = await pending

    expect(result.success).toBe(false)
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('treats a lost success body as unknown, not as proof the workflow failed or can be retried', async () => {
    postMock.mockResolvedValue({ success: false, retryable: false, status: 200,
      error: { code: 'API_RESPONSE_BODY_UNREADABLE', message: 'Failed to read server response' } })
    await expect(postWithRetry('/api/workflow/startRobot', {})).resolves.toMatchObject({
      success: false, retryable: false, error: { code: 'ROBOT_DISPATCH_UNCONFIRMED' },
    })
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('always POSTs first and skips retries only after this turn has completed', async () => {
    mockAlreadyAnswered()
    postMock.mockResolvedValueOnce({ success: false, status: 503 })

    const result = await postWithRetry('/api/workflow/promptRobot', { message: 'hello' }, {
      instanceId: 'inst-1',
      message: 'hello',
      requestId: 'req-1',
    })

    expect(result.success).toBe(true)
    expect(result.data).toEqual({ alreadyAnswered: true })
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('does not resubmit an unanswered command when the tab returns', async () => {
    setDocumentHidden(true)
    mockUnanswered() // Base case
    postMock.mockResolvedValueOnce({ success: false, status: 503, error: { message: 'unavailable' } })

    const pending = postWithRetry('/api/workflow/promptRobot', { message: 'hello' }, {
      instanceId: 'inst-1',
      message: 'hello',
      requestId: 'req-1',
    })

    // First attempt happens immediately, even if hidden
    await jest.advanceTimersByTimeAsync(0)
    expect(postMock).toHaveBeenCalledTimes(1)

    // Returning to a tab is a read recovery signal, not consent to another POST.
    await jest.advanceTimersByTimeAsync(1000)
    expect(postMock).toHaveBeenCalledTimes(1)

    // Reply appears while hidden
    mockAlreadyAnswered()

    // Tab becomes visible
    setDocumentHidden(false)
    document.dispatchEvent(new Event('visibilitychange'))

    const result = await pending
    expect(result.success).toBe(false)
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('does not dispatch a second workflow in a suspended tab', async () => {
    setDocumentHidden(true)
    mockUnanswered() // Base case
    postMock
      .mockResolvedValueOnce({ success: false, status: 503, error: { message: 'unavailable' } })
      .mockResolvedValueOnce({ success: true, data: { ok: true } })

    const pending = postWithRetry('/api/workflow/promptRobot', { message: 'hello' }, {
      instanceId: 'inst-1',
      message: 'hello',
      requestId: 'req-1',
    })

    await jest.advanceTimersByTimeAsync(0)
    expect(postMock).toHaveBeenCalledTimes(1)

    // Even after the previous automatic backoff would have expired.
    await jest.advanceTimersByTimeAsync(2500)

    const result = await pending
    expect(result.success).toBe(false)
    expect(postMock).toHaveBeenCalledTimes(1)
  })
})
