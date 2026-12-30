import { act, renderHook } from '@testing-library/react'
import { useMessageSending } from '@/app/components/simple-messages-view/hooks/useMessageSending'
import { sendAssistantMessage, sendRobotMessage } from '@/app/components/simple-messages-view/hooks/message-send-handlers'
import { enqueuePendingWork } from '@/app/components/simple-messages-view/hooks/pending-work'

const toast = jest.fn()
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' } }) }))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }))
jest.mock('@/app/components/simple-messages-view/hooks/message-send-handlers', () => ({
  sendAssistantMessage: jest.fn(), sendRobotMessage: jest.fn(),
}))
jest.mock('@/app/components/simple-messages-view/hooks/pending-work', () => ({
  buildPendingWorkPayload: jest.fn().mockResolvedValue({}), enqueuePendingWork: jest.fn().mockResolvedValue(true),
}))

function props() {
  return {
    activeRobotInstance: { id: 'instance' }, selectedActivity: 'ask', selectedContext: {} as any,
    skillSelection: { skill_mode: 'auto', skill_slugs: [] } as any,
    messageRef: { current: 'hello' }, logsRef: { current: [] as any[] }, onAddOptimisticMessage: jest.fn(),
    onScrollToBottom: jest.fn(),
  }
}

const effort = { value: 'high' as const, commit: jest.fn(), savePlaceholder: jest.fn(), reportSupport: jest.fn() }

beforeEach(() => { jest.clearAllMocks(); jest.useFakeTimers() })
afterEach(() => { jest.useRealTimers() })

it.each(['busy', 'unavailable', 'robot'])('does not downgrade a linked turn to unscoped or queued work: %s', async mode => {
  const options = props()
  if (mode === 'busy') options.logsRef.current = [{ log_type: 'user_action', details: { status: 'running' } }]
  if (mode === 'robot') options.selectedActivity = 'robot'
  const hook = renderHook(() => useMessageSending({ ...options, connector: { id: mode === 'unavailable' ? undefined : 'account', notice: 'Unavailable' } }))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(sendAssistantMessage).not.toHaveBeenCalled()
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Connector request not sent' }))
})

it('never queues a Canvas editor Ask as an unbound background command', async () => {
  const options = props(), beginCanvasTurn = jest.fn()
  options.logsRef.current = [{ log_type: 'user_action', details: { status: 'running' } }]
  const hook = renderHook(() => useMessageSending({ ...options, hostScreen: { key: 'canvasEditor', title: 'Canvas editor' }, beginCanvasTurn }))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(beginCanvasTurn).not.toHaveBeenCalled(); expect(enqueuePendingWork).not.toHaveBeenCalled()
  expect(sendAssistantMessage).not.toHaveBeenCalled(); expect(options.messageRef.current).toBe('hello')
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Canvas request not sent' }))
})

it('selects the authenticated first Canvas reply address, never leaving its content in an unbound conversation', async () => {
  const instanceId = 'ab1a0a11-0000-4000-8000-000000000001', onNewInstanceCreated = jest.fn(), onCanvasReply = jest.fn()
  jest.mocked(sendAssistantMessage).mockImplementationOnce(async p => {
    p.onAccepted?.({ instanceId, userLogId: 'ab1a0a11-0000-4000-8000-000000000002' })
    p.onCanvasReply?.({ requestId: p.requestId!, instanceId, text: 'Private answer' }); return true
  })
  const hook = renderHook(() => useMessageSending({ ...props(), selectedConversationId: 'new', activeRobotInstance: undefined, onCanvasReply, onNewInstanceCreated }))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(onNewInstanceCreated).toHaveBeenCalledWith(instanceId, false); expect(onCanvasReply).toHaveBeenCalledTimes(1)
})

it('passes the selected connector to Ask without changing the destination instance', async () => {
  jest.mocked(sendAssistantMessage).mockResolvedValue(true)
  const options = props()
  const hook = renderHook(() => useMessageSending({ ...options, connector: { id: 'selected-account', notice: 'Selected' } }))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({
    connectorIdHint: 'selected-account', activeRobotInstance: options.activeRobotInstance, selectedActivity: 'ask',
  }))
  expect(enqueuePendingWork).not.toHaveBeenCalled()
})

it('creates a destination on the first connector send and passes the exact account', async () => {
  const id = 'ab1a0a11-0000-4000-8000-000000000001'
  const createConnectorInstance = jest.fn().mockResolvedValue(id)
  const onNewInstanceCreated = jest.fn()
  jest.mocked(sendAssistantMessage).mockResolvedValue(true)
  const hook = renderHook(() => useMessageSending({ ...props(), activeRobotInstance: undefined,
    connector: { id: 'selected-account', notice: 'Selected' }, createConnectorInstance, onNewInstanceCreated, effort }))
  expect(createConnectorInstance).not.toHaveBeenCalled()
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(createConnectorInstance).toHaveBeenCalledTimes(1)
  expect(effort.savePlaceholder).toHaveBeenCalledWith(id, 'high')
  expect(sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({
    connectorIdHint: 'selected-account', activeRobotInstance: { id }, selectedActivity: 'ask', reasoningEffort: 'high',
  }))
  expect(onNewInstanceCreated).toHaveBeenCalledWith(id, false)
})

it('does not send without the selected connector when instance creation fails', async () => {
  const createConnectorInstance = jest.fn().mockResolvedValue(undefined)
  const onClearMessage = jest.fn()
  const hook = renderHook(() => useMessageSending({ ...props(), activeRobotInstance: undefined,
    connector: { id: 'selected-account', notice: 'Selected' }, createConnectorInstance, onClearMessage }))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(sendAssistantMessage).not.toHaveBeenCalled()
  expect(onClearMessage).not.toHaveBeenCalled()
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Connector request not sent' }))
})

it.each([false, true])('clears sending/thinking on terminal result %s without waiting for realtime', async result => {
  ;(sendAssistantMessage as jest.Mock).mockResolvedValue(result)
  const hook = renderHook(() => useMessageSending(props()))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(hook.result.current.isSendingMessage).toBe(false)
  expect(hook.result.current.isWaitingForResponse).toBe(false)
  expect(hook.result.current.waitingForMessageId).toBeNull()
  hook.unmount()
})

it.each(['running', 'unconfirmed', 'waiting'] as const)('queues only a different draft after stream handoff with no cached action: %s', async phase => {
  jest.mocked(sendAssistantMessage).mockImplementationOnce(async params => {
    params.canSend?.(null)
    if (phase !== 'waiting') params.onTurnStatus?.(phase)
    params.onUnconfirmed?.()
    return false
  })
  const options = props(), onPendingEnqueued = jest.fn()
  const hook = renderHook(() => useMessageSending({ ...options, onPendingEnqueued, effort }))
  const send = () => act(async () => { await hook.result.current.handleSendMessage(undefined, [], true) })
  await send()
  await send()
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  options.messageRef.current = 'Next question'
  await send()
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).toHaveBeenCalledTimes(1)
  expect(onPendingEnqueued).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).toHaveBeenCalledWith(expect.objectContaining({ reasoningEffort: 'high' }))
  expect(hook.result.current.turnStatus.check?.phase).toBe(phase)
})

it('does not jump ahead of a pending or claimed command when history looks idle', async () => {
  const options = props()
  const hook = renderHook(() => useMessageSending({ ...options, queueOccupied: () => true }))
  await act(async () => { await hook.result.current.handleSendMessage(undefined, [], true) })
  expect(sendAssistantMessage).not.toHaveBeenCalled()
  expect(enqueuePendingWork).toHaveBeenCalledTimes(1)
})

it('does not silently unlock while an accepted workflow is still streaming', async () => {
  let complete!: (result: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(() => new Promise(resolve => { complete = resolve }))
  const options = props()
  const hook = renderHook(() => useMessageSending(options))
  let pending!: Promise<void>
  act(() => { pending = hook.result.current.handleSendMessage() })
  await act(async () => { await jest.advanceTimersByTimeAsync(6 * 60 * 1000) })
  expect(hook.result.current.isSendingMessage).toBe(true)
  expect(hook.result.current.isWaitingForResponse).toBe(true)
  options.messageRef.current = 'a new command'
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).toHaveBeenCalledTimes(1)
  expect(options.onScrollToBottom).toHaveBeenCalledTimes(1)
  await act(async () => { complete(true); await pending })
  expect(hook.result.current.isWaitingForResponse).toBe(false)
  hook.unmount()
})

it('keeps the robot send locked beyond 35 seconds without duplicating or queuing the same command', async () => {
  let finish!: (value: boolean) => void
  jest.mocked(sendRobotMessage).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const options = { ...props(), selectedActivity: 'robot' }
  const hook = renderHook(() => useMessageSending(options))
  let pending!: Promise<void>
  act(() => { pending = hook.result.current.handleSendMessage() })
  await act(async () => { await jest.advanceTimersByTimeAsync(90_000) })
  expect(hook.result.current.isSendingMessage).toBe(true)
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(sendRobotMessage).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  await act(async () => { finish(true); await pending })
  expect(hook.result.current.isSendingMessage).toBe(false)
})

it('does not queue behind a stale optimistic row after a failed send', async () => {
  ;(sendAssistantMessage as jest.Mock).mockResolvedValue(false)
  const options = props()
  options.logsRef.current = [{ log_type: 'user_action', details: { temp_message: true, status: 'running' } }]
  const hook = renderHook(() => useMessageSending(options))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  hook.unmount()
})

it.each([false, true])('waits silently before reconciling an unconfirmed stream, accepted: %s', async accepted => {
  const removePreview = jest.fn()
  ;(sendAssistantMessage as jest.Mock).mockImplementation(async ({ onAccepted, onUnconfirmed }) => {
    if (accepted) onAccepted()
    onUnconfirmed()
    return false
  })
  const options = props()
  options.onAddOptimisticMessage.mockReturnValue(removePreview)
  const hook = renderHook(() => useMessageSending(options))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(hook.result.current.isSendingMessage).toBe(false)
  expect(hook.result.current.isWaitingForResponse).toBe(false)
  expect(hook.result.current.turnStatus.check?.phase).toBe('waiting')
  expect(removePreview).not.toHaveBeenCalled()
  await act(async () => { await jest.advanceTimersByTimeAsync(6 * 60 * 1000) })
  expect(hook.result.current.turnStatus.check?.phase).toBe('unknown')
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  act(() => { hook.result.current.clearThinkingState() })
  expect(hook.result.current.isWaitingForResponse).toBe(false)
  hook.unmount()
})

it.each([false, true])('shows the assistant message before admission and rolls back only a failed send: %s', async success => {
  let complete!: (result: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(() => new Promise(resolve => { complete = resolve }))
  const options = props()
  const removeOptimisticMessage = jest.fn()
  options.onAddOptimisticMessage.mockReturnValue(removeOptimisticMessage)
  const hook = renderHook(() => useMessageSending(options))
  let pending!: Promise<void>
  act(() => { pending = hook.result.current.handleSendMessage() })

  expect(options.onAddOptimisticMessage).toHaveBeenCalledWith('hello', expect.objectContaining({
    status: 'sending', request_type: 'ask', request_id: expect.any(String),
  }))
  const details = options.onAddOptimisticMessage.mock.calls[0][1]
  expect(sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ requestId: details.request_id }))
  expect(hook.result.current.isWaitingForResponse).toBe(true)
  expect(removeOptimisticMessage).not.toHaveBeenCalled()
  expect(options.onScrollToBottom).toHaveBeenCalledTimes(1)
  expect(options.onScrollToBottom.mock.invocationCallOrder[0])
    .toBeLessThan(options.onAddOptimisticMessage.mock.invocationCallOrder[0])

  await act(async () => { complete(success); await pending })
  expect(removeOptimisticMessage).toHaveBeenCalledTimes(success ? 0 : 1)
  hook.unmount()
})

it('keeps an accepted message when the stream later fails without replaying it', async () => {
  ;(sendAssistantMessage as jest.Mock).mockImplementation(async ({ onAccepted }) => {
    onAccepted()
    return false
  })
  const options = props()
  const removeOptimisticMessage = jest.fn()
  options.onAddOptimisticMessage.mockReturnValue(removeOptimisticMessage)
  const hook = renderHook(() => useMessageSending(options))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(options.onAddOptimisticMessage).toHaveBeenCalledTimes(1)
  expect(removeOptimisticMessage).not.toHaveBeenCalled()
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  hook.unmount()
})

it('shows a fallback error when an unexpected dispatch exception escapes', async () => {
  ;(sendAssistantMessage as jest.Mock).mockRejectedValue(new Error('Unexpected transport failure'))
  const options = props()
  const removeOptimisticMessage = jest.fn()
  options.onAddOptimisticMessage.mockReturnValue(removeOptimisticMessage)
  const hook = renderHook(() => useMessageSending(options))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(removeOptimisticMessage).toHaveBeenCalledTimes(1)
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }))
  expect(hook.result.current.isSendingMessage).toBe(false)
  expect(hook.result.current.isWaitingForResponse).toBe(false)
  hook.unmount()
})

it('does not queue the retained in-flight assistant draft on a second click', async () => {
  let complete!: (result: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(() => new Promise(resolve => { complete = resolve }))
  const options = props()
  const onClearMessage = jest.fn(() => { options.messageRef.current = '' })
  const hook = renderHook(() => useMessageSending({ ...options, onClearMessage }))
  let pending!: Promise<void>
  act(() => { pending = hook.result.current.handleSendMessage() })
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  expect(onClearMessage).not.toHaveBeenCalled()
  await act(async () => { complete(false); await pending })
  expect(options.messageRef.current).toBe('hello')
  expect(onClearMessage).not.toHaveBeenCalled()
  expect(options.onAddOptimisticMessage).toHaveBeenCalledTimes(1)
  hook.unmount()
})

it.each([false, true])('clears only the successfully sent draft, preserving new edits: %s', async edited => {
  let complete!: (result: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(() => new Promise(resolve => { complete = resolve }))
  const options = props()
  const onClearMessage = jest.fn(() => { options.messageRef.current = '' })
  const hook = renderHook(() => useMessageSending({ ...options, onClearMessage }))
  let pending!: Promise<void>
  act(() => { pending = hook.result.current.handleSendMessage() })
  if (edited) options.messageRef.current = 'new draft'
  await act(async () => { complete(true); await pending })
  expect(options.messageRef.current).toBe(edited ? 'new draft' : '')
  expect(onClearMessage).toHaveBeenCalledTimes(edited ? 0 : 1)
  hook.unmount()
})

it.each([false, true])('clears the admitted assistant draft before completion, preserving later edits: %s', async edited => {
  let accept!: () => void
  let complete!: (result: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(({ onAccepted }) => {
    accept = onAccepted
    return new Promise(resolve => { complete = resolve })
  })
  const options = props()
  const onClearMessage = jest.fn(() => { options.messageRef.current = '' })
  const hook = renderHook(() => useMessageSending({ ...options, onClearMessage }))
  let pending!: Promise<void>
  act(() => { pending = hook.result.current.handleSendMessage() })
  expect(sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ messageToSend: 'hello', onAccepted: expect.any(Function) }))
  if (edited) options.messageRef.current = 'new draft'
  act(() => { accept() })
  expect(options.messageRef.current).toBe(edited ? 'new draft' : '')
  expect(onClearMessage).toHaveBeenCalledTimes(edited ? 0 : 1)
  expect(hook.result.current.isSendingMessage).toBe(true)
  await act(async () => { complete(true); await pending })
  expect(onClearMessage).toHaveBeenCalledTimes(edited ? 0 : 1)
  hook.unmount()
})

it('does not clear another conversation draft after a late successful send', async () => {
  let complete!: (result: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(() => new Promise(resolve => { complete = resolve }))
  const options = props()
  const onClearMessage = jest.fn(() => { options.messageRef.current = '' })
  const hook = renderHook(({ instance }) => useMessageSending({
    ...options, activeRobotInstance: { id: instance }, onClearMessage,
  }), { initialProps: { instance: 'instance' } })
  let pending!: Promise<void>
  act(() => { pending = hook.result.current.handleSendMessage() })
  hook.rerender({ instance: 'other-instance' })
  await act(async () => { complete(true); await pending })
  expect(onClearMessage).not.toHaveBeenCalled()
  expect(options.messageRef.current).toBe('hello')
  hook.unmount()
})

it('keeps a rejected first-message draft and resets the new conversation sent state', async () => {
  ;(sendAssistantMessage as jest.Mock).mockResolvedValue(false)
  const options = props()
  const onClearMessage = jest.fn()
  const onMessageSent = jest.fn()
  const hook = renderHook(() => useMessageSending({
    ...options, activeRobotInstance: undefined, onClearMessage, onMessageSent,
  }))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(options.messageRef.current).toBe('hello')
  expect(onClearMessage).not.toHaveBeenCalled()
  expect(hook.result.current.hasMessageBeenSent).toBe(false)
  expect(hook.result.current.isNewMakinaThinking).toBe(false)
  expect(onMessageSent).toHaveBeenLastCalledWith(false)
  hook.unmount()
})

it.each([false, true])('never queues or resends the retained draft after ambiguous admission, first send: %s', async first => {
  ;(sendAssistantMessage as jest.Mock).mockImplementation(async ({ onUnconfirmed }) => { onUnconfirmed(); return false })
  const options = props()
  const hook = renderHook(() => useMessageSending({ ...options, activeRobotInstance: first ? undefined : options.activeRobotInstance }))
  await act(async () => { await hook.result.current.handleSendMessage() })
  options.logsRef.current = [{ id: 'action', log_type: 'user_action', details: { status: 'running' } } as any]
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  hook.unmount()
})

it('restores the original request across remount even while the first POST is still open', async () => {
  const options = { ...props(), actor: 'actor' }
  let finish!: (value: boolean) => void
  let id!: string
  jest.mocked(sendAssistantMessage).mockImplementation(async params => {
    expect(params.canSend?.('actor')).toBe(true)
    id = params.requestId!
    return new Promise(resolve => { finish = resolve })
  })
  const previous = renderHook(() => useMessageSending(options))
  act(() => { void previous.result.current.handleSendMessage() })
  previous.unmount()
  const next = renderHook(() => useMessageSending(options))
  expect(next.result.current.turnStatus.check?.turn.requestId).toBe(id)
  await act(async () => { await next.result.current.handleSendMessage() })
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  await act(async () => { finish(true) })
  next.unmount()
})

it.each([false, true])('manual retry after reload keeps the original key even after a refused retry (first: %s)', async first => {
  sessionStorage.clear()
  const options = { ...props(), actor: 'actor', activeRobotInstance: first ? undefined : { id: 'instance' } }
  const send = jest.mocked(sendAssistantMessage)
  send.mockImplementationOnce(async params => {
    expect(params.canSend?.('actor')).toBe(true)
    params.onUnconfirmed?.(); return false
  })
  const previous = renderHook(() => useMessageSending({ ...options, effort }))
  await act(async () => { await previous.result.current.handleSendMessage() })
  const original = send.mock.calls[0][0].requestId
  expect(original).toBeTruthy()
  previous.unmount()
  const hook = renderHook(() => useMessageSending({ ...options, effort: { ...effort, value: 'medium' } }))
  for (const success of [false, true]) {
    await act(async () => jest.advanceTimersByTimeAsync(5 * 60_000 + 15_000))
    expect(hook.result.current.turnStatus.check?.phase).toBe('unknown')
    send.mockImplementationOnce(async params => {
      expect(params.canSend?.('actor')).toBe(true)
      return success
    })
    await act(async () => { await hook.result.current.handleSendMessage(undefined, [], true) })
  }
  expect(send.mock.calls.map(([params]) => params.requestId)).toEqual([original, original, original])
  expect(send.mock.calls.map(([params]) => params.reasoningEffort)).toEqual(['high', 'high', 'high'])
  expect(options.onAddOptimisticMessage).toHaveBeenCalledTimes(first ? 0 : 1)
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  expect(hook.result.current.turnStatus.check?.phase).toBe('completed')
  hook.unmount()
})

it('creates one verified Canvas destination on the first manual Ask and sends once', async () => {
  const id = 'ab1a0a11-0000-4000-8000-000000000001'
  const createCanvasInstance = jest.fn().mockResolvedValue(id), onNewInstanceCreated = jest.fn()
  const beginCanvasTurn = jest.fn(), options = props()
  jest.mocked(sendAssistantMessage).mockResolvedValue(true)
  const hook = renderHook(() => useMessageSending({ ...options, activeRobotInstance: undefined,
    hostScreen: { key: 'canvasEditor', title: 'Canvas editor' }, beginCanvasTurn, createCanvasInstance, onNewInstanceCreated }))
  await act(async () => { await hook.result.current.handleSendMessage() })
  expect(createCanvasInstance).not.toHaveBeenCalled()
  await act(async () => { await Promise.all([1,2].map(() => hook.result.current.handleSendMessage(undefined, [], true))) })
  expect(createCanvasInstance).toHaveBeenCalledTimes(1)
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ activeRobotInstance: { id }, messageToSend: 'hello', beginCanvasTurn }))
  expect(onNewInstanceCreated).toHaveBeenCalledWith(id, false)
})
