import { sendAssistantMessage, sendRobotMessage } from '@/app/components/simple-messages-view/hooks/message-send-handlers'
import { contextService } from '@/app/services/context-service'
import { markRobotInstanceErrorIfUnanswered, persistUserActionLog, postWithRetry } from '@/app/components/simple-messages-view/hooks/send-message-reliability'

const getUser = jest.fn()
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { getUser } }) }))
jest.mock('@/app/services/context-service', () => ({ contextService: { getContextData: jest.fn() } }))
jest.mock('@/app/components/simple-messages-view/hooks/send-message-reliability', () => ({
  postWithRetry: jest.fn(), createRequestId: () => 'current-request',
  persistUserActionLog: jest.fn(), markRobotInstanceErrorIfUnanswered: jest.fn(),
}))

const params = {
  messageToSend: 'hello', siteId: 'site', selectedActivity: 'ask',
  selectedContext: {} as any,
  skillSelection: { skill_mode: 'auto', skill_slugs: [] } as any,
  activeRobotInstance: { id: 'instance' }, toast: jest.fn(),
}
const robotParams = {
  ...params, setThinkingStateWithTimeout: jest.fn(), setNewMakinaThinking: jest.fn(),
  clearThinkingState: jest.fn(), clearNewMakinaThinking: jest.fn(),
}

beforeEach(() => {
  jest.resetAllMocks()
  getUser.mockResolvedValue({ data: { user: { id: 'user' } } })
  ;(contextService.getContextData as jest.Mock).mockResolvedValue({ records: [], recordContextOmittedIds: [] })
  ;(postWithRetry as jest.Mock).mockResolvedValue({ success: true })
})

it.each(['low', 'medium', 'high'] as const)('sends %s outside the context on a new Ask', async reasoningEffort => {
  await sendAssistantMessage({ ...params, activeRobotInstance: null, reasoningEffort })
  const body = jest.mocked(postWithRetry).mock.calls[0][1] as Record<string, string>
  expect(body.reasoning_effort).toBe(reasoningEffort)
  expect(body).not.toHaveProperty('instance_id')
  expect(body.context).not.toContain('reasoning_effort')
})

it.each(['plan', 'generate-image', 'generate-video', 'create-document'])('omits effort on %s', async selectedActivity => {
  await sendAssistantMessage({ ...params, selectedActivity, reasoningEffort: 'high' })
  expect(jest.mocked(postWithRetry).mock.calls[0][1]).not.toHaveProperty('reasoning_effort')
})

it('sends without redundant browser identity/log persistence and trusts API persistence', async () => {
  getUser.mockImplementation(() => new Promise(() => {}))
  ;(persistUserActionLog as jest.Mock).mockImplementation(() => new Promise(() => {}))
  await expect(sendAssistantMessage(params)).resolves.toBe(true)
  expect(getUser).not.toHaveBeenCalled()
  expect(jest.mocked(postWithRetry).mock.calls[0][1]).not.toHaveProperty('reasoning_effort')
  expect(persistUserActionLog).not.toHaveBeenCalled()
  expect(postWithRetry).toHaveBeenCalledWith('/api/robots/instance/assistant', expect.objectContaining({
    request_id: 'current-request', client_persisted: false,
  }), { instanceId: 'instance', message: 'hello', requestId: 'current-request' })
})

it.each(['Agrega captions a mi video, y pequeñas animaciones explicativas encima de la cabeza',
  'Solo cambia el color de los captions existentes, no transcribas'])('sends the full Canvas request without passing text to the editor: %s',async messageToSend=>{
  const hint={canvas_id:'abc10000-0000-4000-8000-000000000001',version:1,read_only:false,selection:[],video_layer:'take'}
  const prepare=jest.fn().mockResolvedValue(hint)
  await expect(sendAssistantMessage({...params,messageToSend,beginCanvasTurn:()=>({prepare,current:()=>true})})).resolves.toBe(true)
  expect(prepare.mock.calls).toEqual([[]])
  expect(postWithRetry).toHaveBeenCalledTimes(1)
  expect(postWithRetry).toHaveBeenCalledWith('/api/robots/instance/assistant',expect.objectContaining({message:messageToSend,resource_context:{type:'canvas',id:hint.canvas_id,version:1,read_only:false,selection:[],metadata:{video_layer:'take'}}}),expect.anything())
})

it('sends the account as a turn filter, not part of the prompt, message or selected context', async () => {
  const id = 'abc10000-0000-4000-8000-000000000001'
  await sendAssistantMessage({ ...params, connectorIdHint: id, hostScreen: { key: 'assets', title: 'Assets' } })
  const payload = (postWithRetry as jest.Mock).mock.calls[0][1]
  expect(payload).toMatchObject({ message: 'hello', instance_id: 'instance', connector_id_hint: id })
  expect(JSON.stringify([payload.system_prompt, payload.context])).not.toContain(id)
  expect(JSON.parse(payload.context)).not.toHaveProperty('host_screen')
})

it('never falls back to an unscoped request when a connector has no destination', async () => {
  await expect(sendAssistantMessage({ ...params, activeRobotInstance: undefined,
    connectorIdHint: 'abc10000-0000-4000-8000-000000000001' })).resolves.toBe(false)
  expect(postWithRetry).not.toHaveBeenCalled()
})

it('a first Canvas reply uses only its own authenticated admission and the normal human Ask path', async () => {
  const instance = 'abc10000-0000-4000-8000-000000000001', userLog = 'abc10000-0000-4000-8000-000000000002', onCanvasReply = jest.fn()
  jest.mocked(postWithRetry).mockImplementationOnce(async (_url, _body, options) => {
    if (typeof options === 'object') options.onAccepted?.({ instanceId: instance, userLogId: userLog })
    return { success: true, data: { resource_private: true, assistant_response: 'Private answer', instance_id: instance, user_log_id: userLog } } as any
  })
  await expect(sendAssistantMessage({ ...params, activeRobotInstance: undefined, onCanvasReply })).resolves.toBe(true)
  expect(onCanvasReply).toHaveBeenCalledWith({ requestId: 'current-request', instanceId: instance, text: 'Private answer' })
  expect(postWithRetry).toHaveBeenCalledWith('/api/robots/instance/assistant', expect.not.objectContaining({ resource_context: expect.anything() }), expect.anything())
  expect(persistUserActionLog).not.toHaveBeenCalled()
})

it('transports user-selected speech preferences in context and text-preparation instructions', async () => {
  await expect(sendAssistantMessage({
    ...params,
    selectedActivity: 'generate-audio',
    audioParameters: { format: 'MP3', voice: 'nova', language: 'es', expectedResults: 1 },
  })).resolves.toBe(true)
  const payload = (postWithRetry as jest.Mock).mock.calls[0][1]
  expect(JSON.parse(payload.context)).toMatchObject({
    output_type: 'audio', parameters: { format: 'MP3', voice: 'nova', language: 'es' },
  })
  expect(JSON.parse(payload.context).parameters).not.toHaveProperty('expectedResults')
  expect(payload.system_prompt).toContain('Use the user-selected voice: nova')
  expect(payload.system_prompt).toContain('language code es BEFORE calling generate_audio')
})

it.each(['throw', 'stall'])('shows the original failure even when error telemetry %ss', async mode => {
  ;(postWithRetry as jest.Mock).mockResolvedValue({ success: false, status: 422, error: { message: 'Request rejected.' } })
  ;(markRobotInstanceErrorIfUnanswered as jest.Mock).mockImplementation(() => {
    expect(params.toast).toHaveBeenCalled()
    if (mode === 'throw') throw new Error('logging unavailable')
    return new Promise(() => {})
  })
  await expect(sendAssistantMessage(params)).resolves.toBe(false)
  expect(params.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Request rejected.', variant: 'destructive' }))
})

it('shares the optimistic turn ID with the API and response reconciliation', async () => {
  await expect(sendAssistantMessage({ ...params, requestId: 'optimistic-request' })).resolves.toBe(true)
  expect(postWithRetry).toHaveBeenCalledWith('/api/robots/instance/assistant', expect.objectContaining({
    request_id: 'optimistic-request', client_persisted: false,
  }), expect.objectContaining({ requestId: 'optimistic-request' }))
})

it('does not mark a possibly running workflow failed for interrupted SSE', async () => {
  ;(postWithRetry as jest.Mock).mockResolvedValue({ success: false, retryable: false, error: { message: 'Check the conversation before sending again.' } })
  await expect(sendAssistantMessage(params)).resolves.toBe(false)
  expect(params.toast).toHaveBeenCalled()
  expect(markRobotInstanceErrorIfUnanswered).not.toHaveBeenCalled()
})

it.each([
  [409, 'ASSISTANT_EXECUTION_BUSY', 'This assistant execution is already in progress', 'Assistant is busy'],
  [409, 'PLAN_EXECUTION_BUSY', 'The current plan still owns this turn.', 'Assistant is busy'],
  [503, 'ASSISTANT_CAPACITY_FULL', 'Assistant capacity is temporarily full', 'Assistant is temporarily unavailable'],
  [503, 'ASSISTANT_ADMISSION_UNAVAILABLE', 'Admission is unavailable', 'Assistant is temporarily unavailable'],
  [409, undefined, 'This assistant execution is already in progress', 'Assistant is busy'],
  [503, undefined, 'Assistant capacity is temporarily full', 'Assistant is temporarily unavailable'],
])('never marks admission rejection %s/%s as retries exhausted', async (status, code, message, title) => {
  ;(postWithRetry as jest.Mock).mockResolvedValue({
    success: false, status, error: { code, message },
    ...(code ? { execution_started: false } : {}),
    retryable: true, // Admission classification must not depend on retry metadata.
  })
  await expect(sendAssistantMessage(params)).resolves.toBe(false)
  expect(params.toast).toHaveBeenCalledWith({ title, description: expect.stringContaining('This message was not sent.') })
  expect(markRobotInstanceErrorIfUnanswered).not.toHaveBeenCalled()
  expect(persistUserActionLog).not.toHaveBeenCalled()
})

it('reports context rejection without issuing a POST or trying to write an error log', async () => {
  ;(contextService.getContextData as jest.Mock).mockRejectedValue(new Error('Failed to fetch context data'))
  await expect(sendAssistantMessage(params)).resolves.toBe(false)
  expect(params.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Failed to fetch context data' }))
  expect(postWithRetry).not.toHaveBeenCalled()
  expect(markRobotInstanceErrorIfUnanswered).not.toHaveBeenCalled()
})

it.each([
  ['PLAN_START_NOT_CONFIRMED', 'A start was requested, but this turn could not acquire the executor. No plan step was confirmed.'],
  ['PLAN_CONTINUATION_UNAVAILABLE', 'The previous plan is no longer available to continue. No replacement plan was started.'],
  ['PLAN_OWNERSHIP_UNAVAILABLE', 'This turn paused because the assistant could not verify who should execute the plan.'],
])('reports %s as paused, without claiming completion or repeating it', async (code, message) => {
  const onTurnStatus = jest.fn(), onUnconfirmed = jest.fn()
  ;(postWithRetry as jest.Mock).mockResolvedValue({ success: false, status: 200, error: { code, message } })
  await expect(sendAssistantMessage({ ...params, onTurnStatus, onUnconfirmed })).resolves.toBe(false)
  expect(onTurnStatus).toHaveBeenCalledWith('paused')
  expect(onUnconfirmed).not.toHaveBeenCalled()
  expect(params.toast).toHaveBeenCalledWith({ title: 'Assistant paused', description: message })
  expect(postWithRetry).toHaveBeenCalledTimes(1)
  expect(markRobotInstanceErrorIfUnanswered).not.toHaveBeenCalled()
})

it.each(['running', 'completed', 'failed', 'cancelled', 'unknown'])('recognizes a replay without reporting workflow success (%s)', async action_status => {
  const instance = '00000000-0000-4000-8000-000000000001', userLog = '00000000-0000-4000-8000-000000000002'
  ;(postWithRetry as jest.Mock).mockResolvedValue({ success: true, status: 202,
    data: { code: 'ASSISTANT_REQUEST_RECORDED', replayed: true, action_status, instance_id: instance, user_log_id: userLog } })
  const onAccepted = jest.fn(), onUnconfirmed = jest.fn()
  await expect(sendAssistantMessage({ ...params, activeRobotInstance: { id: instance }, onAccepted, onUnconfirmed })).resolves.toBe(false)
  expect(onAccepted).toHaveBeenCalledTimes(1)
  expect(onUnconfirmed).toHaveBeenCalledTimes(['running', 'unknown'].includes(action_status) ? 1 : 0)
  expect(postWithRetry).toHaveBeenCalledTimes(1)
  expect(markRobotInstanceErrorIfUnanswered).not.toHaveBeenCalled()
})

it.each(['ASSISTANT_STREAM_MISSING', 'ASSISTANT_STREAM_INCOMPLETE', 'ASSISTANT_STREAM_INTERRUPTED', 'ASSISTANT_STREAM_IDLE',
  'ASSISTANT_CONNECTION_UNCONFIRMED', 'ASSISTANT_START_UNCONFIRMED', 'ASSISTANT_ADMISSION_UNCONFIRMED',
  'ASSISTANT_WORKFLOW_INCOMPLETE', 'ASSISTANT_RESPONSE_TIMEOUT', 'ASSISTANT_STATUS_UNAVAILABLE'])(
  'reports %s as unconfirmed tracking, not a failed workflow', async code => {
    ;(postWithRetry as jest.Mock).mockResolvedValue({ success: false, retryable: false, error: { code } })
    const onUnconfirmed = jest.fn()
    await expect(sendAssistantMessage({ ...params, onUnconfirmed })).resolves.toBe(false)
    expect(onUnconfirmed).toHaveBeenCalledTimes(1)
    expect(params.toast).not.toHaveBeenCalled()
    expect(markRobotInstanceErrorIfUnanswered).not.toHaveBeenCalled()
  },
)

it.each([
  ['ASSISTANT_WORKFLOW_CANCELLED', 'Execution cancelled'], ['ASSISTANT_WORKFLOW_SUPERSEDED', 'Execution superseded'],
])('reports %s as a control outcome without error telemetry or a retry invitation', async (code, title) => {
  ;(postWithRetry as jest.Mock).mockResolvedValue({ success: false, status: 200, error: { code } })
  await expect(sendAssistantMessage(params)).resolves.toBe(false)
  expect(params.toast).toHaveBeenCalledWith({ title, description: expect.any(String) })
  expect(JSON.stringify(params.toast.mock.calls)).not.toMatch(/try again|retry|failed|error/i)
  expect(markRobotInstanceErrorIfUnanswered).not.toHaveBeenCalled()
  expect(postWithRetry).toHaveBeenCalledTimes(1)
})

it('does not turn a legacy failed-run frame without a log identity into a task failure or success', async () => {
  ;(postWithRetry as jest.Mock).mockResolvedValue({ success: false, status: 200, retryable: false,
    error: { code: 'ASSISTANT_WORKFLOW_FAILED', message: 'Assistant execution failed.' } })
  const onUnconfirmed = jest.fn()
  await expect(sendAssistantMessage({ ...params, onUnconfirmed, isTurnCompleted: () => true })).resolves.toBe(false)
  expect(onUnconfirmed).toHaveBeenCalledTimes(1)
  expect(params.toast).not.toHaveBeenCalled()
  expect(markRobotInstanceErrorIfUnanswered).not.toHaveBeenCalled()
})

it('times out stalled context and never sends a late request', async () => {
  jest.useFakeTimers()
  try {
    let resolve!: (value: any) => void
    ;(contextService.getContextData as jest.Mock).mockImplementation(() => new Promise(r => { resolve = r }))
    const pending = sendAssistantMessage(params)
    await jest.advanceTimersByTimeAsync(59_999)
    expect(params.toast).not.toHaveBeenCalled()
    await jest.advanceTimersByTimeAsync(1)
    await expect(pending).resolves.toBe(false)
    expect(params.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('context timed out') }))
    resolve({ records: [] })
    await Promise.resolve()
    expect(postWithRetry).not.toHaveBeenCalled()
  } finally { jest.useRealTimers() }
})

it.each([null, { id: 'saved-log' }])('sends an honest client_persisted flag for robot logs: %j', async persisted => {
  ;(persistUserActionLog as jest.Mock).mockResolvedValue(persisted)
  await sendRobotMessage(robotParams)
  expect(postWithRetry).toHaveBeenCalledWith('/api/workflow/promptRobot', expect.objectContaining({
    client_persisted: Boolean(persisted), request_id: 'current-request',
  }), expect.objectContaining({ requestId: 'current-request' }))
})

it('continues robot dispatch with server persistence when the client insert rejects', async () => {
  ;(persistUserActionLog as jest.Mock).mockRejectedValue(new Error('Database unavailable'))
  await sendRobotMessage(robotParams)
  expect(postWithRetry).toHaveBeenCalledWith('/api/workflow/promptRobot', expect.objectContaining({ client_persisted: false }), expect.anything())
})

it('does not mark a robot failed or ask the user to retry if dispatch cannot be confirmed', async () => {
  jest.mocked(postWithRetry).mockResolvedValueOnce({ success: false, retryable: false,
    error: { code: 'ROBOT_DISPATCH_UNCONFIRMED', message: 'Check the robot activity before sending again.' } })
  await expect(sendRobotMessage(robotParams)).resolves.toBe(false)
  expect(robotParams.clearThinkingState).toHaveBeenCalled()
  expect(params.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Workflow status not confirmed' }))
  expect(markRobotInstanceErrorIfUnanswered).not.toHaveBeenCalled()
})

it('clears robot thinking and toasts before failed telemetry can reject', async () => {
  ;(postWithRetry as jest.Mock).mockResolvedValue({ success: false, error: { message: 'Robot failed' } })
  ;(markRobotInstanceErrorIfUnanswered as jest.Mock).mockRejectedValue(new Error('Logging failed'))
  await sendRobotMessage(robotParams)
  expect(robotParams.clearThinkingState).toHaveBeenCalled()
  expect(params.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Robot failed' }))
})