import { fireEvent, render, screen, within } from '@testing-library/react'
import { EmbeddedMessagesView } from '@/app/components/simple-messages-view/embedded'
import type { ScreenAssistantAdapter } from '@/app/components/screen-assistant/contract'
import { usePrivateConversation } from '@/app/components/screen-assistant/use-private-conversation'
import { getBoundAssistantActions } from '@/app/components/screen-assistant/assistant-actions'
import { automationFaqs } from '@/app/components/screen-assistant/faq-automation'

jest.mock('@/app/components/screen-assistant/use-private-conversation')
jest.mock('@/app/components/ui/dictation-button', () => ({ DictationButton: () => null }))

const adapter: ScreenAssistantAdapter = {
  binding: { screen: 'canvases', siteId: 'site', actorId: 'actor', resourceId: null },
  selection: null, freezeBeforeSend: async () => null,
}
const text = '[Open](https://example.invalid/) ![Image](/private.png) <b>literal</b>'
function model(): ReturnType<typeof usePrivateConversation> {
  return { draft: 'Follow up', phase: 'idle', dismissed: false, notice: '', submit: jest.fn(),
    setDraft: jest.fn(), dismiss: jest.fn(), stop: jest.fn(), startInstance: jest.fn().mockResolvedValue(true), turns: [{ id: 'turn', message: text,
      reply: { text, replayed: false, instanceId: 'private-instance' } }] }
}

test('scoped rows render escaped text without activating workspace links, media, or response actions', () => {
  jest.mocked(usePrivateConversation).mockReturnValue(model())
  render(<EmbeddedMessagesView presentation="embedded" adapter={adapter} />)
  const log = within(screen.getByRole('log', { name: 'Private Robots conversation' }))
  expect(log.getAllByText(text)).toHaveLength(2)
  expect(log.queryByRole('img')).toBeNull()
  expect(log.queryByRole('link')).toBeNull()
  expect(log.queryByRole('button')).toBeNull()
})

test('a new instance requires confirmation before leaving a draft and never sends it', async () => {
  const chat = model()
  jest.mocked(usePrivateConversation).mockReturnValue(chat)
  render(<EmbeddedMessagesView presentation="embedded" adapter={adapter} />)
  const trigger = screen.getByRole('button', { name: 'New instance' })
  expect(trigger).toHaveClass('right-1')
  fireEvent.click(trigger)
  const dialog = screen.getByRole('alertdialog', { name: 'Start a new instance?' })
  expect(chat.startInstance).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create instance' }))
  await screen.findByRole('textbox')
  expect(chat.startInstance).toHaveBeenCalledTimes(1)
  expect(chat.submit).not.toHaveBeenCalled()
})

test('drafts an action without sending; preserves a draft and hides actions once there are turns', () => {
  const chat = model()
  const actions = getBoundAssistantActions(adapter.binding, adapter.selection)
  jest.mocked(usePrivateConversation).mockReturnValue({ ...chat, draft: '', turns: [] })
  const pane = () => <EmbeddedMessagesView presentation="embedded" adapter={adapter} guide={automationFaqs.canvases} />
  const view = render(pane())
  const log = screen.getByRole('log', { name: 'Private Robots conversation' })
  const quickStart = () => screen.getByRole('region', { name: 'Quick start' })
  const pick = () => within(quickStart()).getByRole('button', { name: 'List saved canvases' })
  expect(log).not.toContainElement(quickStart())
  expect(screen.getByRole('textbox').closest('.chat-input-container')).toContainElement(quickStart())
  const shortcuts = within(quickStart())
  expect(within(shortcuts.getByRole('tabpanel', { name: 'Quick actions' })).getAllByRole('button')).toHaveLength(actions.length)
  fireEvent.keyDown(shortcuts.getByRole('tab', { name: 'FAQ' }), { key: 'Enter' })
  expect(within(shortcuts.getByRole('tabpanel', { name: 'FAQ' })).getAllByRole('button')).toHaveLength(Math.min(4, automationFaqs.canvases.entries.length))
  fireEvent.keyDown(shortcuts.getByRole('tab', { name: 'Quick actions' }), { key: 'Enter' })
  fireEvent.click(pick())
  expect(chat.setDraft).toHaveBeenCalledWith(actions[0].prompt)
  expect(screen.getByRole('textbox')).toHaveFocus()
  expect(chat.submit).not.toHaveBeenCalled()
  jest.mocked(usePrivateConversation).mockReturnValue({ ...chat, turns: [] })
  view.rerender(pane())
  jest.mocked(chat.setDraft).mockClear()
  fireEvent.click(pick())
  expect(chat.setDraft).not.toHaveBeenCalled()
  jest.mocked(usePrivateConversation).mockReturnValue(chat)
  view.rerender(pane())
  expect(within(quickStart()).queryByRole('button', { name: 'List saved canvases' })).toBeNull()
  expect(within(quickStart()).queryByRole('tablist')).toBeNull()
  expect(within(quickStart()).getByRole('button', { name: 'Show all' })).toBeVisible()
  jest.mocked(usePrivateConversation).mockReturnValue({ ...chat, draft: '', turns: [] })
  view.rerender(pane())
  expect(pick()).toBeEnabled()
})

test('preserves a reader’s position across replies and resumes following on Latest', () => {
  const chat = model()
  jest.mocked(usePrivateConversation).mockReturnValue(chat)
  const pane = () => <EmbeddedMessagesView presentation="embedded" adapter={adapter} />
  const view = render(pane()), log = screen.getByRole('log')
  let height = 800
  Object.defineProperties(log, { scrollHeight: { get: () => height }, clientHeight: { value: 200 } })
  view.rerender(pane())
  expect(log.scrollTop).toBe(600)
  log.scrollTop = 200; fireEvent.scroll(log)
  height = 1200
  jest.mocked(usePrivateConversation).mockReturnValue({ ...chat, turns: [...chat.turns, { id: 'next', message: 'New turn' }] })
  view.rerender(pane())
  expect(log.scrollTop).toBe(200)
  fireEvent.click(screen.getByRole('button', { name: 'Jump to latest log' }))
  expect(log.scrollTop).toBe(1000)
  expect(chat.submit).not.toHaveBeenCalled()
})

test('Help Send and Enter submit once each; composition, multiline edits, and an unresolved turn do not send', () => {
  const chat = model()
  jest.mocked(usePrivateConversation).mockReturnValue(chat)
  const pane = () => <EmbeddedMessagesView presentation="embedded" adapter={adapter} />
  const view = render(pane()), input = screen.getByRole('textbox')
  const send = screen.getByRole('button', { name: 'Send' })
  expect(send).toHaveClass('btn-primary')
  expect(send).toHaveAttribute('data-permission', 'allow')
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(chat.submit).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(jest.mocked(chat.submit).mock.calls).toEqual([[]])
  fireEvent.click(send)
  expect(jest.mocked(chat.submit).mock.calls).toEqual([[], []])
  jest.mocked(usePrivateConversation).mockReturnValue({ ...chat, phase: 'unknown' })
  view.rerender(pane())
  expect(send).toBeDisabled()
  fireEvent.submit(input.closest('form')!)
  fireEvent.click(screen.getByRole('button', { name: 'Check status' }))
  expect(jest.mocked(chat.submit).mock.calls).toEqual([[], [], [true]])
})