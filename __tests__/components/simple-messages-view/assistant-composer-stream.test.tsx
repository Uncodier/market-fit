import React, { useLayoutEffect, useRef } from 'react'
import { TextDecoder } from 'node:util'
import { randomBytes, randomUUID } from 'node:crypto'
import { rememberTurn, restoreTurn, turnScope } from '@/app/components/simple-messages-view/hooks/pending-turn-storage'
import { OriginalTurnNotice } from '@/app/components/simple-messages-view/components/OriginalTurnNotice'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MessageInput } from '@/app/components/simple-messages-view/components/MessageInput'
import { useMessageSending } from '@/app/components/simple-messages-view/hooks/useMessageSending'
import { useOptimizedMessageState } from '@/app/hooks/useOptimizedMessageState'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

const toast = jest.fn()
const getSession = jest.fn()
const actionRead = jest.fn()
const actionQuery = { eq: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), abortSignal: jest.fn().mockReturnThis(), maybeSingle: actionRead }
const from = jest.fn(() => actionQuery)
let site = 'site'
const originalTextDecoder = globalThis.TextDecoder
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: site } }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from, auth: { getSession: () => getSession() } }) }))
jest.mock('@/app/services/context-service', () => ({ contextService: { getContextData: async () => ({ records: [] }) } }))
jest.mock('@/app/components/simple-messages-view/hooks/pending-work', () => ({
  buildPendingWorkPayload: jest.fn(), enqueuePendingWork: jest.fn(),
}))
jest.mock('@/app/components/simple-messages-view/hooks/useAttachmentUpload', () => ({
  useAttachmentUpload: () => ({ uploadFile: jest.fn(), isUploading: false }),
}))
jest.mock('@/app/components/simple-messages-view/hooks/useRequirementStatus', () => ({
  useRequirementStatus: () => ({ requirementStatuses: [] }),
}))
jest.mock('@/app/components/simple-messages-view/components/ActivitySelector', () => ({ ActivitySelector: () => null }))
jest.mock('@/app/components/simple-messages-view/components/SkillSelector', () => ({ SkillSelector: () => null }))
jest.mock('@/app/components/simple-messages-view/components/MediaParametersToolbar', () => ({ MediaParametersToolbar: () => null }))
jest.mock('@/app/components/simple-messages-view/components/InstanceContextUsage', () => ({ InstanceContextUsage: () => null }))
jest.mock('@/app/components/ui/context-selector-modal', () => ({ ContextSelectorModal: () => null }))
jest.mock('@/app/components/context/context-mention-picker', () => ({ ContextMentionPicker: () => null }))

function Composer({ instanceId = 'instance', actor, logs = [], onAssistantInstanceAdmitted }: {
  instanceId?: string | null; actor?: string; logs?: InstanceLog[]; onAssistantInstanceAdmitted?: (instanceId: string) => void
}) {
  const { message, setMessage, messageRef, handleMessageChange, clearMessage, textareaRef } = useOptimizedMessageState('', 'stream-composer-test')
  const logsRef = useRef(logs)
  useLayoutEffect(() => { logsRef.current = logs }, [logs])
  const activeRobotInstance = instanceId ? { id: instanceId } : undefined
  const selectedContext = { leads: [], contents: [], requirements: [], tasks: [], campaigns: [], quotations: [], deals: [], records: [] }
  const { handleSendMessage, turnStatus } = useMessageSending({
    activeRobotInstance, actor, onAssistantInstanceAdmitted, selectedActivity: 'ask', selectedContext,
    skillSelection: { skill_mode: 'auto', skill_slugs: [] }, messageRef, logsRef, onClearMessage: clearMessage,
  })
  return <><span aria-label="Observed turn phase">{turnStatus.check?.phase}</span><section aria-label="Turn feedback">
    <OriginalTurnNotice phase={turnStatus.check?.phase} foundInstance={!activeRobotInstance ? turnStatus.check?.foundInstance : undefined} />
  </section><MessageInput
    message={message}
    selectedActivity="ask"
    selectedContext={selectedContext}
    onMessageChange={setMessage}
    handleMessageChange={handleMessageChange}
    onActivityChange={jest.fn()}
    onContextChange={jest.fn()}
    onSubmit={(release, recipients) => handleSendMessage(release, recipients, true)}
    disabled={false}
    placeholder="Type a message"
    textareaRef={textareaRef}
    imageParameters={{ format: 'PNG', aspectRatio: '1:1', quality: 'hd' }}
    videoParameters={{ aspectRatio: '16:9', resolution: '720p', duration: 6 }}
    audioParameters={{ format: 'MP3', voice: 'auto', language: 'auto' }}
    onImageParameterChange={jest.fn()}
    onVideoParameterChange={jest.fn()}
    onAudioParameterChange={jest.fn()}
    activeRobotInstance={activeRobotInstance}
    skillSelection={{ skill_mode: 'auto', skill_slugs: [] }}
    onSkillSelectionChange={jest.fn()}
  /></>
}

// The composer also has an independent microphone live region, even while idle.
const turnFeedback = () => within(screen.getByRole('region', { name: 'Turn feedback' }))

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  site = 'site'
  getSession.mockReset()
  jest.clearAllMocks()
  getSession.mockResolvedValue({ data: { session: { access_token: randomBytes(20).toString('hex'), user: { id: 'actor' } } } })
  // jsdom does not expose the stream decoder provided by browsers.
  Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, value: TextDecoder })
})

afterEach(() => {
  Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, value: originalTextDecoder })
})

function mockAssistantStream() {
  const pendingReads: Array<(result: { value: Uint8Array; done: boolean }) => void> = []
  ;(fetch as jest.Mock).mockResolvedValue({
    ok: true, status: 200, headers: { get: () => 'text/event-stream' },
    body: { getReader: () => ({
      read: () => new Promise<{ value: Uint8Array; done: boolean }>(resolve => pendingReads.push(resolve)),
      cancel: async () => {}, releaseLock: () => {},
    }) },
  })
  return pendingReads
}

it.each(['first send', 'existing instance', 'malformed instance', 'no action id', 'no view actor',
  'site changed', 'actor changed and returned', 'unmounted'])('only adopts a current first-send admission: %s', async scenario => {
  const reads = mockAssistantStream(), select = jest.fn(), instanceId = randomUUID(), userLogId = randomUUID()
  const pane = (actor?: string) => <Composer instanceId={scenario === 'existing instance' ? instanceId : null}
    actor={actor} onAssistantInstanceAdmitted={select} />
  const view = render(pane(scenario === 'no view actor' ? undefined : 'actor'))
  expect(fetch).not.toHaveBeenCalled()
  const input = screen.getByPlaceholderText('Type a message')
  fireEvent.change(input, { target: { value: 'Original question' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(reads).toHaveLength(1))
  if (scenario === 'site changed') { site = 'other-site'; view.rerender(pane('actor')) }
  if (scenario === 'actor changed and returned') { view.rerender(pane('other-actor')); view.rerender(pane('actor')) }
  if (scenario === 'unmounted') view.unmount()
  const envelope = { type: 'accepted', success: true, instance_id: scenario === 'malformed instance' ? '/other' : instanceId,
    ...(scenario !== 'no action id' && { user_log_id: userLogId }) }
  const accepted = `event: accepted\ndata: ${JSON.stringify(envelope)}\n\n`
  await act(async () => { reads.shift()!({ value: Buffer.from(accepted + accepted), done: false }) })
  if (scenario === 'first send') {
    expect(select.mock.calls).toEqual([[instanceId]])
    const { request_id } = JSON.parse((fetch as jest.Mock).mock.calls[0][1].body)
    expect(restoreTurn('actor', site, instanceId)).toMatchObject({ requestId: request_id, instanceId })
    expect(input).toHaveValue('')
  } else expect(select).not.toHaveBeenCalled()
  // Even a valid-looking destination in a model's result must not redirect the conversation.
  const result = { type: 'completed', success: true, data: { instance_id: randomUUID(), user_log_id: randomUUID() } }
  await act(async () => { reads.shift()!({ value: Buffer.from(`event: completed\ndata: ${JSON.stringify(result)}\n\n`), done: false }) })
  expect(select).toHaveBeenCalledTimes(scenario === 'first send' ? 1 : 0)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each(['Enter', 'Send'])('clears the /robots composer on a real SSE acceptance via %s, before completion', async method => {
  const pendingReads = mockAssistantStream()
  render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'Review this' } })
  if (method === 'Enter') fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' })
  else fireEvent.click(screen.getByRole('button', { name: 'Send' }))

  expect(textarea).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  await waitFor(() => expect(pendingReads).toHaveLength(1))
  expect(fetch).toHaveBeenCalledWith('/api/robots/instance/assistant', expect.objectContaining({
    method: 'POST', body: expect.stringContaining('Review this'),
  }))
  expect(textarea.value).toBe('Review this')
  expect(textarea).toBeDisabled()

  await act(async () => {
    pendingReads.shift()!({ value: Buffer.from(': keepalive\n\n'), done: false })
  })
  expect(textarea).toBeDisabled()
  expect(textarea.value).toBe('Review this')

  await act(async () => {
    pendingReads.shift()!({ value: Buffer.from('event: accepted\ndata: {"type":"accepted","success":true}\n\n'), done: false })
  })
  const valueAfterAcceptance = textarea.value
  expect(textarea).toBeEnabled()
  expect(textarea).toHaveFocus()
  expect(window.localStorage.getItem('input-cache-stream-composer-test')).toBeNull()
  await waitFor(() => expect(pendingReads).toHaveLength(1))
  await act(async () => {
    pendingReads.shift()!({ value: Buffer.from('event: completed\ndata: {"type":"completed","success":true}\n\n'), done: false })
  })
  expect(valueAfterAcceptance).toBe('')
  expect(toast).not.toHaveBeenCalled()
})

it('preserves a new draft written after acceptance while the assistant is still working', async () => {
  const pendingReads = mockAssistantStream()
  render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'First request' } })
  fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' })
  await waitFor(() => expect(pendingReads).toHaveLength(1))
  expect(textarea).toBeDisabled()
  await act(async () => {
    pendingReads.shift()!({ value: Buffer.from('event: accepted\ndata: {"type":"accepted","success":true}\n\n'), done: false })
  })
  expect(textarea.value).toBe('')
  expect(textarea).toBeEnabled()
  fireEvent.change(textarea, { target: { value: 'New draft' } })
  expect(textarea.value).toBe('New draft')
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
  await waitFor(() => expect(pendingReads).toHaveLength(1))
  await act(async () => {
    pendingReads.shift()!({ value: Buffer.from('event: completed\ndata: {"type":"completed","success":true}\n\n'), done: false })
  })
  expect(textarea.value).toBe('New draft')
})

it('retains the /robots draft when the server rejects admission', async () => {
  ;(fetch as jest.Mock).mockResolvedValue({
    ok: false, status: 409, headers: { get: () => 'application/json' },
    text: async () => JSON.stringify({
      success: false, execution_started: false,
      error: { code: 'ASSISTANT_EXECUTION_BUSY', message: 'This assistant execution is already in progress' },
    }),
  })
  render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'Retry this' } })
  fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' })
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Assistant is busy' })))
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(textarea.value).toBe('Retry this')
  expect(textarea).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
})

const incompleteMessage = 'Assistant execution paused before completion. Its progress is saved in this session.'

it.each([
  ['ASSISTANT_WORKFLOW_INCOMPLETE', 'Assistant status unconfirmed'],
  ['ASSISTANT_WORKFLOW_CONTINUING', 'Assistant is still working'],
  ['ASSISTANT_PRIVATE_CONTEXT_UNAVAILABLE', 'Assistant paused'],
])('does not show a generic error or resend after SSE %s', async (code, title) => {
  const pendingReads = mockAssistantStream()
  render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'First request' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(pendingReads).toHaveLength(1))
  await act(async () => {
    pendingReads.shift()!({ value: Buffer.from('event: accepted\ndata: {"type":"accepted","success":true}\n\n'), done: false })
  })
  fireEvent.change(textarea, { target: { value: 'My next draft' } })
  await act(async () => {
    const error = { code, message: incompleteMessage }
    pendingReads.shift()!({ value: Buffer.from(`event: error\ndata: ${JSON.stringify({ success: false, error })}\n\n`), done: false })
  })
  if (code === 'ASSISTANT_PRIVATE_CONTEXT_UNAVAILABLE') {
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title }))
  } else expect(toast).not.toHaveBeenCalled()
  expect(textarea.value).toBe('My next draft')
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each(['same turn', 'earlier turn', 'other instance', 'unmounted'])('scopes late SSE notices to the current turn: %s', async scenario => {
  const pendingReads = mockAssistantStream()
  const view = render(<Composer />)
  fireEvent.change(screen.getByPlaceholderText('Type a message'), { target: { value: 'Repeated text' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(pendingReads).toHaveLength(1))
  const { request_id } = JSON.parse((fetch as jest.Mock).mock.calls[0][1].body)
  await act(async () => {
    pendingReads.shift()!({ value: Buffer.from('event: accepted\ndata: {"type":"accepted","success":true}\n\n'), done: false })
  })
  if (scenario === 'unmounted') view.unmount()
  else view.rerender(<Composer instanceId={scenario === 'other instance' ? 'another-instance' : 'instance'} logs={[{
    id: 'saved', instance_id: 'instance', site_id: 'site', log_type: 'user_action', level: 'info',
    message: 'Repeated text', created_at: new Date().toISOString(),
    details: { status: 'completed', request_id: scenario === 'same turn' ? request_id : 'unrelated-request' },
  }]} />)
  await act(async () => {
    const error = { code: 'ASSISTANT_WORKFLOW_INCOMPLETE', message: incompleteMessage }
    pendingReads.shift()!({ value: Buffer.from(`event: error\ndata: ${JSON.stringify({ success: false, error })}\n\n`), done: false })
  })
  expect(toast).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([
  ['paused', 'ASSISTANT_INTERRUPTED_PAUSED', 'paused'],
  ['paused', 'ASSISTANT_EVIDENCE_DELIVERED', 'paused'],
  ['continuing', 'ASSISTANT_WORKFLOW_CONTINUING', 'running'],
])('tracks a semantic %s frame (%s) without an error, another post or a duplicate notice', async (type, code, phase) => {
  const pendingReads = mockAssistantStream()
  render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'Review my request' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(pendingReads).toHaveLength(1))
  await act(async () => {
    pendingReads.shift()!({ value: Buffer.from('event: accepted\ndata: {"type":"accepted","success":true}\n\n'), done: false })
  })
  fireEvent.change(textarea, { target: { value: 'A different draft' } })
  await act(async () => {
    const data = { type, success: false, execution_status: type, error: { code, message: 'Public status from the assistant.' } }
    pendingReads.shift()!({ value: Buffer.from(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`), done: false })
  })
  expect(screen.getByLabelText('Observed turn phase')).toHaveTextContent(phase)
  expect(toast).not.toHaveBeenCalled()
  expect(textarea.value).toBe('A different draft')
  expect(fetch).toHaveBeenCalledTimes(1)
})

const receipt = { code: 'ASSISTANT_REQUEST_RECORDED', replayed: true, action_status: 'paused',
  instance_id: randomUUID(), user_log_id: randomUUID() }
const original = { id: receipt.user_log_id, instance_id: receipt.instance_id, status: 'paused' }
function sendReplay(returned: Record<string, unknown> = receipt) {
  ;(fetch as jest.Mock).mockResolvedValue({ ok: true, status: 202, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(returned) })
  fireEvent.change(screen.getByPlaceholderText('Type a message'), { target: { value: 'Original request' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
}

it('binds a keyed first-send replay after a lost admission response to the original paused conversation', async () => {
  // Restore the receipt left by a prior first send. Only an explicit click on
  // the original unresolved draft may replay that key; mounting must not post.
  const requestId = randomUUID()
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() - 6 * 60_000)
  try { rememberTurn({ actor: 'actor', scope: turnScope('actor', site), siteId: site, requestId, message: 'Original request', activity: 'ask' }) }
  finally { clock.mockRestore() }
  actionRead.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValue({ data: original, error: null })
  const view = render(<Composer instanceId={null} actor="actor" />)
  await waitFor(() => expect(screen.getByLabelText('Observed turn phase')).toHaveTextContent('unknown'))
  expect(fetch).not.toHaveBeenCalled()
  sendReplay()
  expect(await screen.findByRole('link', { name: 'Open conversation' })).toHaveAttribute('href', `/robots?instance=${receipt.instance_id}`)
  expect(turnFeedback().getByRole('status')).toHaveTextContent('The original turn was paused.')
  expect(screen.getByPlaceholderText('Type a message')).toHaveValue('')
  expect(fetch).toHaveBeenCalledTimes(1)
  const body = JSON.parse((fetch as jest.Mock).mock.calls[0][1].body)
  expect(body).not.toHaveProperty('instance_id')
  expect(body.request_id).toBe(requestId)
  expect(from).toHaveBeenCalledTimes(2)
  expect(from).toHaveBeenCalledWith('instance_logs')
  expect(actionQuery.eq.mock.calls).toEqual(expect.arrayContaining(Object.entries({ site_id: 'site', user_id: 'actor',
    log_type: 'user_action', trusted_user_action: true, 'details->>prompt_source': 'assistant_route', 'details->>request_id': body.request_id })))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })) })
  expect(fetch).toHaveBeenCalledTimes(1)
  view.rerender(<Composer instanceId={null} actor="another-actor" />)
  expect(screen.queryByRole('link', { name: 'Open conversation' })).not.toBeInTheDocument()
  expect(turnFeedback().queryByRole('status')).not.toBeInTheDocument()
  expect(toast).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each(['wrong instance', 'wrong log', 'malformed instance', 'missing log', 'different active instance',
  'no longer paused', 'missing row', 'denied read', 'no view actor', 'signed out', 'changed session'])('never adopts an unverified paused receipt: %s', async scenario => {
  const instance = scenario === 'different active instance' ? randomUUID() : null
  actionRead.mockResolvedValue({ data: scenario === 'missing row' ? null : { ...original, status: scenario === 'no longer paused' ? 'running' : 'paused' },
    error: scenario === 'denied read' ? { message: 'private read diagnostic' } : null })
  render(<Composer instanceId={instance} actor={scenario === 'no view actor' ? undefined : 'actor'} />)
  if (scenario === 'signed out' || scenario === 'changed session') {
    getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'actor' }, access_token: randomBytes(20).toString('hex') } } })
      .mockResolvedValue({ data: { session: scenario === 'signed out' ? null : { user: { id: 'another-actor' } } } })
  }
  sendReplay({ ...receipt, instance_id: scenario === 'malformed instance' ? '/other' : scenario === 'wrong instance' ? randomUUID() : receipt.instance_id,
    user_log_id: scenario === 'missing log' ? '' : scenario === 'wrong log' ? randomUUID() : receipt.user_log_id })
  expect(await turnFeedback().findByRole('status')).toHaveTextContent('The status of the original turn could not be confirmed.')
  expect(screen.queryByRole('link', { name: 'Open conversation' })).not.toBeInTheDocument()
  expect(screen.getByPlaceholderText('Type a message')).toHaveValue('Original request')
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })) })
  expect(fetch).toHaveBeenCalledTimes(1)
  if (['no view actor','missing log','malformed instance','different active instance'].includes(scenario)) expect(from).not.toHaveBeenCalled()
  expect(toast).not.toHaveBeenCalled()
})

it.each(['actor', 'site', 'instance', 'leave and return', 'unmount'])('does not attach a late status or link after changing %s during verification', async change => {
  let settle!: (row: unknown) => void
  actionRead.mockImplementation(() => new Promise(resolve => { settle = resolve }))
  const view = render(<Composer instanceId={null} actor="actor" />)
  sendReplay()
  await waitFor(() => expect(actionRead).toHaveBeenCalledTimes(1))
  if (change === 'site') site = 'another-site'
  if (change === 'unmount') view.unmount()
  else if (change === 'leave and return') {
    view.rerender(<Composer instanceId={null} actor="another-actor" />)
    view.rerender(<Composer instanceId={null} actor="actor" />)
  } else view.rerender(<Composer instanceId={change === 'instance' ? receipt.instance_id : null} actor={change === 'actor' ? 'another-actor' : 'actor'} />)
  await act(async () => { settle({ data: original, error: null }) })
  expect(screen.queryByRole('link', { name: 'Open conversation' })).not.toBeInTheDocument()
  if (change !== 'unmount') expect(turnFeedback().queryByRole('status')).not.toBeInTheDocument()
  else expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(toast).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('shows a neutral status for a failed run with an unconfirmed checkpoint, not completion of a neighboring action', async () => {
  const pendingReads = mockAssistantStream()
  const view = render(<Composer actor="actor" />)
  fireEvent.change(screen.getByPlaceholderText('Type a message'), { target: { value: 'Original request' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(pendingReads).toHaveLength(1))
  const { request_id } = JSON.parse((fetch as jest.Mock).mock.calls[0][1].body)
  const row = { id: 'another-action', instance_id: 'instance', site_id: 'site', user_id: 'actor', log_type: 'user_action', level: 'info',
    message: 'Original request', created_at: new Date().toISOString(), trusted_user_action: true,
    details: { status: 'completed', request_id, prompt_source: 'assistant_route' } } as InstanceLog
  view.rerender(<Composer actor="actor" logs={[row, { ...row, id: 'action', user_id: 'another-actor' }]} />)
  await act(async () => { pendingReads.shift()!({ value: Buffer.from('event: accepted\ndata: {"type":"accepted","success":true,"user_log_id":"action"}\n\n'), done: false }) })
  await act(async () => { pendingReads.shift()!({ value: Buffer.from('event: unconfirmed\ndata: {"type":"unconfirmed","execution_status":"unconfirmed","success":false,"user_log_id":"action","error":{"code":"ASSISTANT_STATUS_UNAVAILABLE"}}\n\n'), done: false }) })
  expect(turnFeedback().getByRole('status')).toHaveTextContent('The status of the original turn could not be confirmed.')
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(toast).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
})
