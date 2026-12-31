import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { listInstanceMembers, notifyInstanceMention } from '@/lib/robots/instance-members'
import { MessageInput } from '@/app/components/simple-messages-view/components/MessageInput'
import { useMessageSending } from '@/app/components/simple-messages-view/hooks/useMessageSending'
import { useOptimizedMessageState } from '@/app/hooks/useOptimizedMessageState'
import { sendAssistantMessage, sendRobotMessage } from '@/app/components/simple-messages-view/hooks/message-send-handlers'
import { enqueuePendingWork } from '@/app/components/simple-messages-view/hooks/pending-work'
import type { ReasoningEffort } from '@/lib/robots/ask-effort'
import { useAskEffort } from '@/app/components/simple-messages-view/hooks/use-ask-effort'

jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' } }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
const toast = jest.fn()
jest.mock('@/app/hooks/use-user-data', () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }))
jest.mock('@/app/components/simple-messages-view/hooks/message-send-handlers', () => ({
  sendAssistantMessage: jest.fn(), sendRobotMessage: jest.fn(),
}))
jest.mock('@/app/components/simple-messages-view/hooks/pending-work', () => ({
  buildPendingWorkPayload: jest.fn().mockResolvedValue({}), enqueuePendingWork: jest.fn(),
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
jest.mock('swr', () => ({ __esModule: true, default: () => ({ data: { context: null } }) }))
jest.mock('@/app/components/ui/context-selector-modal', () => ({ ContextSelectorModal: () => null }))
jest.mock('@/app/hooks/use-context-entities-search', () => ({ useContextEntitiesSearch: () => ({
  enabledCollections: [], searchResults: {}, loading: false, searchAll: jest.fn(),
}) }))
jest.mock('@/lib/robots/instance-members', () => ({ listInstanceMembers: jest.fn(), notifyInstanceMention: jest.fn() }))
const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle: jest.fn() }
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: () => query }) }))

it.each([false, true])('uses the primary Send button for assistantPane=%s', assistantPane => {
  render(<Composer assistantPane={assistantPane} />)
  const send = screen.getByRole('button', { name: 'Send' })
  expect(send).toHaveAttribute('type', 'submit')
  expect(send).toBeDisabled()
  expect(send).toHaveClass('btn-primary')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'A question' } })
  expect(send).toBeEnabled()
})

const attach = jest.fn()
const originalObserver = globalThis.ResizeObserver
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } })
afterAll(() => { globalThis.ResizeObserver = originalObserver })
function Composer({ instanceId = 'instance', disabled = false, activity = 'ask', busy = false, assistantPane = false, supported = true, persisted = false } = {}) {
  const [value, commit] = React.useState<ReasoningEffort>('low')
  const preference = useAskEffort(persisted, 'me', 'site', { id: instanceId, site_id: 'site' })
  const effort = persisted ? preference : { value, commit, supported, savePlaceholder: jest.fn(), reportSupport: jest.fn() }
  const selectedContext = { leads: [], contents: [], requirements: [], tasks: [], campaigns: [], quotations: [], deals: [], records: [] }
  const { message, setMessage, messageRef, handleMessageChange, clearMessage, textareaRef } = useOptimizedMessageState('', 'robot-composer-test')
  const { handleSendMessage } = useMessageSending({
    effort: assistantPane ? undefined : effort,
    activeRobotInstance: { id: instanceId },
    selectedActivity: activity,
    logsRef: { current: busy ? [{ id: 'busy', log_type: 'user_action', level: 'info', message: 'Ask',
      created_at: '2026-12-30T00:00:00Z', details: { status: 'running' } }] : [] },
    selectedContext,
    skillSelection: { skill_mode: 'auto', skill_slugs: [] },
    messageRef,
    onClearMessage: clearMessage,
  })
  return <MessageInput
    effort={effort} onAttachFiles={attach}
    assistantPane={assistantPane}
    message={message}
    selectedActivity={activity}
    selectedContext={selectedContext}
    onMessageChange={setMessage}
    handleMessageChange={handleMessageChange}
    onActivityChange={jest.fn()}
    onContextChange={jest.fn()}
    onSubmit={handleSendMessage}
    disabled={disabled}
    placeholder="Type a message"
    textareaRef={textareaRef}
    imageParameters={{ format: 'PNG', aspectRatio: '1:1', quality: 'standard' }}
    videoParameters={{ aspectRatio: '16:9', resolution: '720p', duration: 5 }}
    audioParameters={{ format: 'MP3' }}
    onImageParameterChange={jest.fn()}
    onVideoParameterChange={jest.fn()}
    onAudioParameterChange={jest.fn()}
    activeRobotInstance={{ id: instanceId }}
    viewerId="me"
    skillSelection={{ skill_mode: 'auto', skill_slugs: [] }}
    onSkillSelectionChange={jest.fn()}
  />
}

beforeEach(() => {
  window.localStorage.clear()
  jest.clearAllMocks()
  jest.mocked(listInstanceMembers).mockResolvedValue([
    { userId: 'ada', name: 'Ada', hasAccess: false, canManage: true, explicitAccess: false },
    { userId: 'sam', name: 'Sam', hasAccess: true, canManage: true, explicitAccess: false },
    { userId: 'me', name: 'Myself', hasAccess: true, canManage: true, explicitAccess: false },
  ])
  query.maybeSingle.mockResolvedValue({ data: { id: 'persisted-log' } })
})

it('sends the optimistic level while the preference write is still in flight without a saving indicator', async () => {
  let finish!: (response: Response) => void
  jest.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ reasoning_effort: null }) } as Response)
    .mockReturnValueOnce(new Promise(done => { finish = done }))
  jest.mocked(sendAssistantMessage).mockResolvedValueOnce(true)
  render(<Composer persisted />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'send now' } })
  const brain = await screen.findByRole('button', { name: /Reasoning effort: 2/ })
  fireEvent.mouseEnter(brain)
  const slider = screen.getByRole('slider')
  fireEvent.keyDown(slider, { key: 'End' })
  expect(slider).toHaveAttribute('aria-valuenow', '10')
  expect(slider).not.toHaveAttribute('aria-disabled', 'true')
  expect(screen.queryByText(/Saving/)).toBeNull()
  const send = screen.getByRole('button', { name: 'Send' })
  expect(send).toBeEnabled()
  await act(async () => { fireEvent.click(send) })
  expect(sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ reasoningEffort: 'astra-max' }))
  await act(async () => finish({ ok: true, json: async () => ({ reasoning_effort: 'astra-max' }) } as Response))
})

it('changes effort with arrows, returns focus on Escape, and sends only the committed level', async () => {
  jest.mocked(sendAssistantMessage).mockResolvedValueOnce(true)
  render(<Composer />)
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: 'draft' } })
  const brain = screen.getByRole('button', { name: 'Reasoning effort: 1 · GPT-6.2 Sol · Low' })
  expect(brain.textContent).toBe('')
  fireEvent.click(brain)
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '1 · GPT-6.2 Sol · Low')
  expect(screen.getByText('For simple questions and quick replies.')).toBeVisible()
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' })
  expect(screen.getByText('A balance of speed and depth.')).toBeVisible()
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' })
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '3 · GPT-6.2 Sol · High')
  expect(screen.getByText('For complex analysis and multi-step tasks.')).toBeVisible()
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(brain).toHaveFocus())
  expect(brain).toHaveAccessibleName('Reasoning effort: 3 · GPT-6.2 Sol · High')
  expect(input).toHaveValue('draft')
  expect(sendAssistantMessage).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })) })
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ reasoningEffort: 'high' }))
})

it('crosses from Sol Max into Astra and sends the level 10 ID, not a model override', async () => {
  jest.mocked(sendAssistantMessage).mockResolvedValueOnce(true)
  render(<Composer />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'draft' } })
  fireEvent.click(screen.getByRole('button', { name: /Reasoning effort:/ }))
  const slider = screen.getByRole('slider')
  expect(slider).toHaveAttribute('aria-valuemax', '10')
  for (let step = 1; step < 5; step++) fireEvent.keyDown(slider, { key: 'ArrowRight' })
  expect(slider).toHaveAttribute('aria-valuetext', '5 · GPT-6.2 Sol · Max')
  fireEvent.keyDown(slider, { key: 'ArrowRight' })
  expect(slider).toHaveAttribute('aria-valuetext', '6 · GPT-6.3 Astra · Low')
  fireEvent.keyDown(slider, { key: 'End' })
  expect(slider).toHaveAttribute('aria-valuetext', '10 · GPT-6.3 Astra · Max')
  fireEvent.keyDown(document, { key: 'Escape' })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })) })
  expect(sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ reasoningEffort: 'astra-max' }))
})

it('keeps context usage and dictation outside More options while files stay inside', async () => {
  const { rerender } = render(<Composer />)
  expect(screen.queryByRole('button', { name: 'Attach file' })).toBeNull()
  const usage = screen.getByRole('button', { name: /^Context usage:/ })
  const dictate = screen.getByRole('button', { name: 'Dictate a request' })
  expect(usage).toBeVisible()
  expect(dictate).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'More options' }))
  expect(screen.getByRole('button', { name: /^Context usage:/ })).toBe(usage)
  expect(screen.getByRole('button', { name: 'Dictate a request' })).toBe(dictate)
  const files = [new File(['1'], 'one.txt'), new File(['2'], 'two.txt')]
  fireEvent.change(screen.getByLabelText('Attach file', { selector: 'input' }), { target: { files } })
  expect(attach).toHaveBeenCalledWith(files)
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(screen.getByRole('button', { name: 'More options' })).toHaveFocus())
  fireEvent.paste(screen.getByRole('textbox'), { clipboardData: { files } })
  fireEvent.drop(screen.getByRole('textbox'), { dataTransfer: { files } })
  expect(attach).toHaveBeenCalledTimes(3)
  rerender(<Composer assistantPane />)
  fireEvent.paste(screen.getByRole('textbox'), { clipboardData: { files } })
  expect(attach).toHaveBeenCalledTimes(3)
  expect(screen.queryByRole('button', { name: /Reasoning effort|Context usage/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'More options' }))
  expect(screen.getByRole('button', { name: 'Attach file' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Add secret' })).toHaveAttribute('data-composer-tool')
  fireEvent.change(screen.getByLabelText('Attach file', { selector: 'input' }), { target: { files } })
  expect(attach).toHaveBeenCalledTimes(4)
  expect(sendAssistantMessage).not.toHaveBeenCalled()
})

it('starts and stops dictation directly from the composer without submitting', () => {
  const recognition = { start: jest.fn(), stop: jest.fn(), abort: jest.fn(), onend: jest.fn(), onresult: jest.fn() }
  const browser = window as Window & { webkitSpeechRecognition?: jest.Mock }
  browser.webkitSpeechRecognition = jest.fn(() => recognition)
  try {
    render(<Composer />)
    fireEvent.click(screen.getByRole('button', { name: 'Dictate a request' }))
    expect(recognition.start).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('textbox')).toHaveFocus()
    expect(recognition.abort).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }))
    expect(recognition.stop).toHaveBeenCalledTimes(1)
    act(() => { recognition.onresult({ results: [{ 0: { transcript: 'Test request' } }] }); recognition.onend() })
    expect(screen.getByRole('textbox')).toHaveValue('Test request')
    expect(sendAssistantMessage).not.toHaveBeenCalled()
  } finally { delete browser.webkitSpeechRecognition }
})

function pressBrain() {
  const brain = screen.getByRole('button', { name: 'Reasoning effort: 1 · GPT-6.2 Sol · Low' })
  brain.setPointerCapture = jest.fn()
  const pointer = (type: string, clientX: number, clientY: number) => fireEvent(brain,
    Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }), { pointerId: 7 }))
  pointer('pointerdown', 150, 180)
  expect(brain.setPointerCapture).toHaveBeenCalledWith(7)
  const thumb = screen.getByRole('slider')
  const root = thumb.closest<HTMLElement>('[data-slider-root]')!
  jest.spyOn(root, 'getBoundingClientRect').mockReturnValue({ width: 100, left: 100 } as DOMRect)
  return { brain, thumb, pointer }
}

it('expands effort on press and commits the release position, not the last preview', () => {
  render(<Composer />)
  const { brain, thumb, pointer } = pressBrain()
  pointer('pointermove', 150, 60)
  expect(thumb).toHaveAttribute('aria-valuetext', '6 · GPT-6.3 Astra · Low')
  expect(brain).toHaveAccessibleName('Reasoning effort: 1 · GPT-6.2 Sol · Low')
  pointer('pointerup', 193, 60)
  fireEvent.click(brain, { detail: 1 })
  expect(brain).toHaveAccessibleName('Reasoning effort: 9 · GPT-6.3 Astra · Extra')
  expect(screen.queryByRole('slider')).toBeNull()
  expect(sendAssistantMessage).not.toHaveBeenCalled()
})

it('keeps the slider open on a tap and discards a cancelled Brain drag', () => {
  render(<Composer />)
  const { brain, thumb, pointer } = pressBrain()
  pointer('pointerup', 151, 179)
  fireEvent.click(brain, { detail: 1 })
  expect(thumb).toHaveAttribute('aria-valuetext', '1 · GPT-6.2 Sol · Low')
  pointer('pointerdown', 150, 180)
  pointer('pointermove', 200, 60)
  expect(thumb).toHaveAttribute('aria-valuetext', '10 · GPT-6.3 Astra · Max')
  pointer('pointercancel', 200, 60)
  expect(screen.queryByRole('slider')).toBeNull()
  expect(brain).toHaveAccessibleName('Reasoning effort: 1 · GPT-6.2 Sol · Low')
})

it('previews a drag without committing until release', () => {
  render(<Composer />)
  const trigger = screen.getByRole('button', { name: 'Reasoning effort: 1 · GPT-6.2 Sol · Low' })
  fireEvent.click(trigger)
  const thumb = screen.getByRole('slider')
  const root = thumb.closest<HTMLElement>('[data-slider-root]')!
  jest.spyOn(root, 'getBoundingClientRect').mockReturnValue({ width: 100, left: 0 } as DOMRect)
  root.setPointerCapture = jest.fn()
  root.releasePointerCapture = jest.fn()
  root.hasPointerCapture = () => true
  const move = (type: string, clientX: number) => fireEvent(root, new MouseEvent(type, { clientX, bubbles: true }))
  move('pointerdown', 0); move('pointermove', 50)
  expect(thumb).toHaveAttribute('aria-valuetext', '6 · GPT-6.3 Astra · Low')
  move('pointermove', 99)
  expect(trigger).toHaveAccessibleName('Reasoning effort: 1 · GPT-6.2 Sol · Low')
  move('pointerup', 99)
  expect(trigger).toHaveAccessibleName('Reasoning effort: 10 · GPT-6.3 Astra · Max')
  expect(sendAssistantMessage).not.toHaveBeenCalled()
})

it('explains unsupported models without offering a slider', () => {
  render(<Composer supported={false} />)
  fireEvent.click(screen.getByRole('button', { name: /current Ask model does not support/ }))
  expect(screen.queryByRole('slider')).toBeNull()
  expect(screen.getByText(/current Ask model does not support/)).toBeVisible()
})

it('requires explicit consent before adding a restricted member and delivers only on confirmed send', async () => {
  let accept!: () => void
  let complete!: (success: boolean) => void
  jest.mocked(sendAssistantMessage).mockImplementation(({ onAccepted }) => {
    accept = onAccepted!
    return new Promise(resolve => { complete = resolve })
  })
  render(<Composer />)
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: 'Hello @' } })
  fireEvent.click(await screen.findByRole('button', { name: /Ada/ }))
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Extend instance access?')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(input).toHaveValue('Hello @')
  expect(screen.queryByRole('button', { name: 'Myself' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Ada/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Grant access on send' }))
  expect(input).toHaveValue('Hello @Ada ')
  fireEvent.change(input, { target: { value: 'Hello @Ada @sa' } })
  const sam = await screen.findByRole('button', { name: 'Sam' })
  expect(sam).toContainElement(screen.getByText('S'))
  expect(screen.getByText('Sam').parentElement).toHaveClass('w-full', 'justify-start', 'text-left')
  fireEvent.click(sam)
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(query.maybeSingle).not.toHaveBeenCalled()
  expect(notifyInstanceMention).not.toHaveBeenCalled()
  await act(async () => { accept() })
  expect(query.eq).toHaveBeenCalledWith('details->>request_id', jest.mocked(sendAssistantMessage).mock.calls[0][0].requestId)
  expect(notifyInstanceMention).toHaveBeenCalledWith('instance', 'persisted-log', 'ada', true)
  expect(notifyInstanceMention).toHaveBeenCalledWith('instance', 'persisted-log', 'sam', false)
  await act(async () => { complete(true) })
  expect(notifyInstanceMention).toHaveBeenCalledTimes(2)
})

it('never notifies on admission failure or for an edited-away mention', async () => {
  jest.mocked(sendAssistantMessage).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  render(<Composer />)
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: '@sa' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Sam' }))
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(input).toBeEnabled())
  expect(query.maybeSingle).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'Hi everyone' } })
  fireEvent.change(input, { target: { value: '@Sam is plain text' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(input).toHaveValue(''))
  expect(notifyInstanceMention).not.toHaveBeenCalled()
})

it('retains a mentioned draft instead of queuing work or extending access before it is sent', async () => {
  render(<Composer busy />)
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: '@sa' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Sam' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })) })
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Wait to send mentions' }))
  expect(input).toHaveValue('@Sam ')
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  expect(notifyInstanceMention).not.toHaveBeenCalled()
})

it('preserves failed robot drafts, uses the robot request ID on success, and never replays work on notification failure', async () => {
  jest.mocked(sendRobotMessage).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  jest.mocked(notifyInstanceMention).mockRejectedValueOnce(new Error('Access revoked'))
  render(<Composer activity="robot" />)
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: '@sa' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Sam' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })) })
  expect(input).toHaveValue('@Sam ')
  expect(notifyInstanceMention).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })) })
  expect(input).toHaveValue('')
  expect(query.eq).toHaveBeenCalledWith('details->>request_id', jest.mocked(sendRobotMessage).mock.calls[1][0].requestId)
  expect(notifyInstanceMention).toHaveBeenCalledTimes(1)
  expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Message sent' }))
  expect(sendRobotMessage).toHaveBeenCalledTimes(2)
})

it('disables restricted options for a non-manager and does not load a roster for a new instance', async () => {
  jest.mocked(listInstanceMembers).mockResolvedValue([{ userId: 'ada', name: 'Ada', hasAccess: false, canManage: false, explicitAccess: false }])
  const view = render(<Composer instanceId="" />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '@ad' } })
  expect(listInstanceMembers).not.toHaveBeenCalled()
  view.rerender(<Composer instanceId="another-instance" />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '@ada' } })
  expect(await screen.findByRole('button', { name: /Ada/ })).toBeDisabled()
  expect(listInstanceMembers).toHaveBeenCalledWith('another-instance')
})

it.each(['Enter', 'Send'])('clears the robot textarea on accepted send via %s, before completion', async method => {
  let accept!: () => void
  let complete!: (value: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(({ onAccepted }) => {
    accept = onAccepted
    return new Promise(resolve => { complete = resolve })
  })
  render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'Hello Robots' } })
  if (method === 'Enter') fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' })
  else fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ messageToSend: 'Hello Robots' }))
  expect(textarea.value).toBe('Hello Robots')
  expect(textarea).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  act(() => { accept() })
  expect(textarea.value).toBe('')
  expect(textarea).toBeEnabled()
  expect(textarea).toHaveFocus()
  await act(async () => { complete(true); await Promise.resolve() })
})

it('keeps the robot textarea text when admission fails', async () => {
  let complete!: (value: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(() => new Promise(resolve => { complete = resolve }))
  render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'Try again' } })
  fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' })
  expect(textarea).toBeDisabled()
  await act(async () => { complete(false) })
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(textarea.value).toBe('Try again')
  expect(textarea).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
})

it('ignores repeated Enter and form submissions while awaiting acceptance', async () => {
  let complete!: (value: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(() => new Promise(resolve => { complete = resolve }))
  render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'Send once' } })
  fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' })
  fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' })
  fireEvent.submit(textarea.closest('form')!)
  expect(sendAssistantMessage).toHaveBeenCalledTimes(1)
  expect(enqueuePendingWork).not.toHaveBeenCalled()
  await act(async () => { complete(false) })
})

it.each([false, true])('keeps a queued submission locked when the previous stream completes (queue success: %s)', async queued => {
  let accept!: () => void
  let complete!: (value: boolean) => void
  let saveQueue!: (value: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(({ onAccepted }) => {
    accept = onAccepted
    return new Promise(resolve => { complete = resolve })
  })
  ;(enqueuePendingWork as jest.Mock).mockImplementation(() => new Promise(resolve => { saveQueue = resolve }))
  render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'First message' } })
  fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' })
  act(() => { accept() })
  fireEvent.change(textarea, { target: { value: 'Next message' } })
  await act(async () => { fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' }) })
  expect(enqueuePendingWork).toHaveBeenCalledTimes(1)
  expect(textarea).toBeDisabled()
  await act(async () => { complete(true) })
  expect(textarea).toBeDisabled()
  expect(textarea.value).toBe('Next message')
  await act(async () => { saveQueue(queued) })
  expect(textarea).toBeEnabled()
  expect(textarea.value).toBe(queued ? '' : 'Next message')
})

it('unlocks on conversation changes and ignores late acceptance from the previous conversation', async () => {
  let accept!: () => void
  let complete!: (value: boolean) => void
  ;(sendAssistantMessage as jest.Mock).mockImplementation(({ onAccepted }) => {
    accept = onAccepted
    return new Promise(resolve => { complete = resolve })
  })
  const { rerender } = render(<Composer />)
  const textarea = screen.getByPlaceholderText('Type a message') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'First message' } })
  fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' })
  expect(textarea).toBeDisabled()
  rerender(<Composer instanceId="other-instance" />)
  expect(textarea).toBeEnabled()
  fireEvent.change(textarea, { target: { value: 'Other conversation draft' } })
  act(() => { accept() })
  await act(async () => { complete(true) })
  expect(textarea.value).toBe('Other conversation draft')
  expect(textarea).toBeEnabled()
})

it('does not submit when the composer is externally disabled', () => {
  render(<Composer disabled />)
  const textarea = screen.getByPlaceholderText('Type a message')
  expect(textarea).toBeDisabled()
  fireEvent.submit(textarea.closest('form')!)
  expect(sendAssistantMessage).not.toHaveBeenCalled()
})