import type { ReactNode } from 'react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { createEvent, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react'
import { ChatInput } from '@/app/components/chat/ChatInput'
import { getCopywriting, getCopyTemplateApproval } from '@/app/copywriting/actions'
import { useChannelSelector } from '@/app/hooks/useChannelSelector'
import { useCommentReplySelection } from '@/app/hooks/useCommentReplySelection'
import type { ChatMessage } from '@/app/types/chat'

jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ isLayoutCollapsed: false }) }))
jest.mock('@/app/hooks/useChannelSelector', () => ({ useChannelSelector: jest.fn() }))
jest.mock('@/app/copywriting/actions', () => ({ getCopywriting: jest.fn(), getCopyTemplateApproval: jest.fn() }))
jest.mock('@/app/components/chat/ChannelSelector', () => ({ ChannelSelector: () => null }))

function channelState(isUpdatingChannel = false): ReturnType<typeof useChannelSelector> {
  return {
    selectedChannel: 'call', setSelectedChannel: jest.fn(), availableChannels: ['call'],
    isUpdatingChannel,
  }
}

function props() {
  return {
    setMessage: jest.fn(), isLoading: false,
    handleSendMessage: jest.fn().mockResolvedValue(undefined), handleKeyDown: jest.fn(),
    conversationId: 'conversation-1',
  }
}

const consentedLead = {
  id: 'lead-1', phone: '+12025550123', do_not_call: false,
  voice_call_consent_status: 'granted', voice_call_consent_at: '2026-01-01T00:00:00Z',
}

const commentMetadata = {
  source: 'comment', outstand_post_id: 'post-a', platform_comment_id: 'provider-comment',
  network: 'instagram', publisher_account_id: 'account-a', post_title: 'Summer collection',
  publisher_username: 'our-store',
}
const firstComment: ChatMessage = {
  id: '10000000-0000-4000-8000-000000000001', role: 'user', text: 'Which size?',
  timestamp: new Date('2026-10-01T10:00:00Z'), metadata: commentMetadata,
}
const latestComment: ChatMessage = {
  ...firstComment, id: '10000000-0000-4000-8000-000000000002', text: 'Is it available?',
  timestamp: new Date('2026-10-01T11:00:00Z'),
}

function CommentComposer({ callbacks }: { callbacks: ReturnType<typeof props> }) {
  const selection = useCommentReplySelection(callbacks.conversationId, 'site', commentMetadata, [latestComment, firstComment])
  return <ChatInput {...callbacks} commentReplySelection={selection} />
}

describe('ChatInput send guards', () => {
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: jest.fn() })
  })
  afterAll(() => { Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView') })
  beforeEach(() => { jest.clearAllMocks(); jest.mocked(useChannelSelector).mockReturnValue(channelState()) })

  it('personalizes in the editor, preserves WhatsApp tokens and updates template eligibility on edit and undo', async () => {
    const callbacks = { ...props(), siteId: 'site', siteName: 'Store', leadData: { id: 'lead', mergeName: 'Ana Silva' } }
    const item = { id: 'copy', title: 'Greeting', content: 'Hi {{lead.first_name}} from {{site.name}}', copy_type: 'other' as const,
      status: null, target_audience: null, use_case: null, notes: null }
    jest.mocked(getCopywriting).mockResolvedValue({ canWrite: false, items: [item] })
    jest.mocked(getCopyTemplateApproval).mockResolvedValue('approved')
    const { rerender } = render(<ChatInput {...callbacks} />)
    fireEvent.click(screen.getByRole('button', { name: 'Insert copywriting text' }))
    fireEvent.click(await screen.findByRole('button', { name: /Greeting/ }))
    const textarea = screen.getByRole('textbox')
    expect(textarea).toHaveValue('Hi Ana from Store')
    expect(callbacks.setMessage).toHaveBeenLastCalledWith('Hi Ana from Store')
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel: 'whatsapp', availableChannels: ['whatsapp'] })
    rerender(<ChatInput {...callbacks} isChatListCollapsed />)
    expect(textarea).toHaveValue(item.content)
    expect(await screen.findByText('Approved template')).toBeVisible()
    expect(getCopyTemplateApproval).toHaveBeenCalledWith('site', 'copy', item.content)
    fireEvent.change(textarea, { target: { value: `${item.content}!` } })
    expect(screen.getByText('Template required')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Replace draft with original template' }))
    expect(textarea).toHaveValue(item.content)
    expect(callbacks.setMessage).toHaveBeenLastCalledWith(item.content)
    expect(screen.getByText('Approved template')).toBeVisible()
    fireEvent.change(textarea, { target: { value: 'Edited for {{lead.first_name}}: {{1}}' } })
    jest.mocked(useChannelSelector).mockReturnValue(channelState())
    rerender(<ChatInput {...callbacks} />)
    expect(textarea).toHaveValue('Edited for Ana: {{1}}')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    fireEvent.keyDown(textarea, { key: 'Enter' })
    fireEvent.submit(textarea.closest('form')!)
    expect(callbacks.handleKeyDown).not.toHaveBeenCalled()
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    fireEvent.change(textarea, { target: { value: 'Edited for Ana: Monday' } })
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
  })

  it('loads saved copy on demand and inserts a search result at the selection without sending', async () => {
    const callbacks = props()
    const item = { id: 'copy', title: 'Greeting', content: 'hello', copy_type: 'other' as const,
      status: null, target_audience: null, use_case: null, notes: null }
    jest.mocked(getCopywriting).mockResolvedValue({ canWrite: false, items: [item, { ...item, id: 'two', title: 'Closing', content: 'bye' }] })
    render(<ChatInput {...callbacks} siteId="site" />)
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'Say X now' } })
    textarea.setSelectionRange(4, 5)
    expect(getCopywriting).not.toHaveBeenCalled()
    const trigger = screen.getByRole('button', { name: 'Insert copywriting text' })
    expect(trigger.querySelector('[data-tool-label]')).toHaveTextContent('Copywriting')
    expect(trigger).toHaveAttribute('data-composer-tool')
    expect(trigger.parentElement?.firstElementChild).toBe(trigger)
    fireEvent.click(trigger)
    expect(screen.getByRole('status', { name: 'Loading saved copy…' })).toBeVisible()
    await screen.findByRole('button', { name: /Closing/ })
    expect(screen.queryByRole('link', { name: 'New Copy' })).not.toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading saved copy…' })).not.toBeInTheDocument()
    expect(getCopywriting).toHaveBeenCalledWith('site')
    fireEvent.change(screen.getByRole('textbox', { name: 'Search saved copy' }), { target: { value: 'hello' } })
    expect(screen.queryByRole('button', { name: /Closing/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Greeting/ }))
    expect(textarea).toHaveValue('Say hello now')
    expect(callbacks.setMessage).toHaveBeenCalledWith('Say hello now')
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(textarea).toHaveFocus()
  })

  it('links directly to new copy when the library is empty and the user can write', async () => {
    jest.mocked(getCopywriting).mockResolvedValue({ canWrite: true, items: [] })
    const callbacks = props()
    render(<ChatInput {...callbacks} siteId="site" />)
    fireEvent.click(screen.getByRole('button', { name: 'Insert copywriting text' }))
    const link = await screen.findByRole('link', { name: 'New Copy' })
    expect(link).toHaveAttribute('href', '/copywriting?new=true')
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
  })

  it('offers a safe retry when the authoritative channel could not load', () => {
    const retryChannelLoad = jest.fn()
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(true),
      channelLoadError: 'Unable to verify the conversation channel. Retry before sending.', retryChannelLoad })
    const callbacks = props()
    render(<ChatInput {...callbacks} message="Draft preserved" />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Draft preserved' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to verify')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Retry channel' }))
    expect(retryChannelLoad).toHaveBeenCalledTimes(1)
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox')).toHaveValue('Draft preserved')
  })

  it.each(['whatsapp', 'telegram', 'messenger'])('selects Text/Audio on %s and propagates through click, submit and Enter', channel => {
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel: channel, availableChannels: ['web', channel] })
    const callbacks = props()
    render(<ChatInput {...callbacks} message="Draft" />)
    expect(screen.getByRole('button', { name: 'Text' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(callbacks.handleSendMessage).toHaveBeenLastCalledWith(expect.anything(), 'text')
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }))
    expect(callbacks.handleSendMessage).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    fireEvent.submit(screen.getByRole('textbox').closest('form')!)
    expect(callbacks.handleSendMessage).toHaveBeenLastCalledWith(expect.anything(), 'audio')
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    expect(callbacks.handleKeyDown).toHaveBeenLastCalledWith(expect.anything(), 'audio')
    expect(screen.getByRole('button', { name: 'Audio' })).toHaveAttribute('aria-pressed', 'true')
    if (channel === 'whatsapp') {
      expect(screen.getByText('Audio is requested. When the WhatsApp messaging window is closed, a compatible template may be delivered instead.')).toBeVisible()
    } else {
      expect(screen.queryByText(/compatible template/)).not.toBeInTheDocument()
    }
  })

  it.each(['web', 'email', 'instagram', 'sms', 'voice', 'facebook'])('hides formats on %s', selectedChannel => {
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel })
    render(<ChatInput {...props()} />)
    expect(screen.queryByRole('group', { name: 'Response format' })).not.toBeInTheDocument()
  })

  it('resets audio after an unsupported channel or conversation change without discarding the draft', () => {
    const callbacks = props()
    const state = { ...channelState(), selectedChannel: 'whatsapp', availableChannels: ['web', 'whatsapp'] }
    jest.mocked(useChannelSelector).mockReturnValue(state)
    const { rerender } = render(<ChatInput {...callbacks} message="Draft" />)
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }))
    jest.mocked(useChannelSelector).mockReturnValue({ ...state, selectedChannel: 'web' })
    rerender(<ChatInput {...callbacks} message="Draft kept" />)
    expect(screen.queryByRole('group', { name: 'Response format' })).not.toBeInTheDocument()
    jest.mocked(useChannelSelector).mockReturnValue(state)
    rerender(<ChatInput {...callbacks} message="Draft" />)
    expect(screen.getByRole('button', { name: 'Text' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }))
    rerender(<ChatInput {...callbacks} message="Draft" conversationId="conversation-2" />)
    expect(screen.getByRole('button', { name: 'Text' })).toHaveAttribute('aria-pressed', 'true')
    expect(callbacks.setMessage).not.toHaveBeenCalled()
  })

  it('disables the format while sending and preserves Audio on failure', () => {
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel: 'telegram', availableChannels: ['telegram'] })
    const callbacks = props()
    const { rerender } = render(<ChatInput {...callbacks} message="Draft" />)
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }))
    rerender(<ChatInput {...callbacks} message="Draft" isLoading />)
    expect(screen.getByRole('button', { name: 'Audio' })).toBeDisabled()
    rerender(<ChatInput {...callbacks} message="Draft" />)
    expect(screen.getByRole('button', { name: 'Audio' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps the floating margins transparent and interactive controls usable', () => {
    const { container } = render(<ChatInput {...props()} />)
    const surface = container.querySelector('.chat-input-container')
    const textarea = screen.getByRole('textbox')

    expect(surface).toHaveClass('bg-transparent', 'pointer-events-none')
    expect(surface).not.toHaveClass('bg-background/95')
    expect(textarea.closest('form')).toHaveClass('pointer-events-auto')
    expect(screen.getByRole('status')).toHaveClass('pointer-events-auto')
    expect(textarea).toHaveClass('bg-background')
  })

  it('blocks all send paths through a historical channel that was deactivated', () => {
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel: 'whatsapp', availableChannels: ['web'] })
    const callbacks = props()
    render(<ChatInput {...callbacks} message="Keep my draft" />)
    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'Keep my draft' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    fireEvent.submit(textarea.closest('form')!)
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('inactive or unavailable')
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(callbacks.handleKeyDown).not.toHaveBeenCalled()
    expect(textarea).toHaveValue('Keep my draft')
  })

  it('blocks Enter and native form submission during channel update without inserting a newline', () => {
    jest.mocked(useChannelSelector).mockReturnValue(channelState(true))
    const callbacks = props()
    render(<ChatInput {...callbacks} />)
    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'Keep this draft' } })
    const enter = createEvent.keyDown(textarea, { key: 'Enter', code: 'Enter', cancelable: true })
    fireEvent(textarea, enter)
    fireEvent.submit(textarea.closest('form')!)

    expect(enter.defaultPrevented).toBe(true)
    expect(callbacks.handleKeyDown).not.toHaveBeenCalled()
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(textarea).toHaveValue('Keep this draft')
  })

  it('still permits Shift+Enter while a channel update is in progress', () => {
    jest.mocked(useChannelSelector).mockReturnValue(channelState(true))
    const callbacks = props()
    render(<ChatInput {...callbacks} />)
    const textarea = screen.getByRole('textbox')
    const newline = createEvent.keyDown(textarea, { key: 'Enter', shiftKey: true, cancelable: true })
    fireEvent(textarea, newline)
    expect(newline.defaultPrevented).toBe(false)
    expect(callbacks.handleKeyDown).toHaveBeenCalledTimes(1)
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
  })

  it('uses the current key and send callbacks when only callbacks change', () => {
    const previous = props()
    const { rerender } = render(<ChatInput {...previous} />)
    const next = { ...previous, handleKeyDown: jest.fn(), handleSendMessage: jest.fn().mockResolvedValue(undefined) }
    rerender(<ChatInput {...next} />)
    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'Draft' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    expect(previous.handleKeyDown).not.toHaveBeenCalled()
    expect(previous.handleSendMessage).not.toHaveBeenCalled()
    expect(next.handleKeyDown).toHaveBeenCalledTimes(1)
    expect(next.handleSendMessage).toHaveBeenCalledTimes(1)
  })

  it('uses the current fallback message setter when only it changes', () => {
    const previous = props()
    const { rerender } = render(<ChatInput {...previous} />)
    const setMessage = jest.fn()
    rerender(<ChatInput {...previous} setMessage={setMessage} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Draft' } })
    expect(previous.setMessage).not.toHaveBeenCalled()
    expect(setMessage).toHaveBeenCalledWith('Draft')
  })

  it('explains why a contactless voice conversation cannot start a call instead of acting as assistant chat', () => {
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel: 'voice', availableChannels: ['voice'] })
    const callbacks = props()
    render(<ChatInput {...callbacks} leadData={null} />)
    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'Follow up' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    fireEvent.submit(textarea.closest('form')!)
    expect(screen.getByRole('status')).toHaveTextContent('No call started. Link this conversation')
    expect(screen.getByRole('button', { name: 'Start call' })).toBeDisabled()
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(callbacks.handleKeyDown).not.toHaveBeenCalled()
  })

  it('labels linked voice sends as outbound calls and blocks while routing is loading', () => {
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel: 'voice', availableChannels: ['voice'] })
    const callbacks = props()
    const { rerender } = render(<ChatInput {...callbacks} leadData={{ id: 'lead-1' }} isConversationReady={false} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Greeting' } })
    expect(screen.getByRole('button', { name: 'Start call' })).toBeDisabled()
    rerender(<ChatInput {...callbacks} leadData={consentedLead} isConversationReady />)
    expect(screen.getByRole('status')).toHaveTextContent('Start an outbound call')
    expect(screen.getByRole('button', { name: 'Start call' })).toBeEnabled()
  })

  it.each([
    [{ voice_call_consent_status: 'revoked', voice_call_consent_at: null }, 'explicitly opted out'],
    [{ voice_call_consent_status: 'denied' }, 'explicitly opted out'],
    [{ do_not_call: true }, 'do-not-call'],
    [{ phone: undefined }, 'international phone number'],
  ])('blocks voice button, Enter and native submit with an actionable reason: %j', (overrides, reason) => {
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel: 'voice', availableChannels: ['voice'] })
    const callbacks = props()
    render(<ChatInput {...callbacks} leadData={{ ...consentedLead, ...overrides }} />)
    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'Keep this greeting' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    fireEvent.submit(textarea.closest('form')!)
    expect(screen.getByRole('status')).toHaveTextContent(reason)
    expect(screen.getByRole('button', { name: 'Start call' })).toBeDisabled()
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(callbacks.handleKeyDown).not.toHaveBeenCalled()
    expect(textarea).toHaveValue('Keep this greeting')
  })

  it.each([
    { voice_call_consent_status: 'unknown', voice_call_consent_at: null },
    { voice_call_consent_status: undefined, voice_call_consent_at: undefined },
    { voice_call_consent_status: 'granted', voice_call_consent_at: 'invalid' },
  ])('allows voice button, Enter and native submit without recorded consent: %j', overrides => {
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel: 'voice', availableChannels: ['voice'] })
    const callbacks = props()
    render(<ChatInput {...callbacks} leadData={{ ...consentedLead, ...overrides }} />)
    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'Follow-up greeting' } })
    expect(screen.getByRole('status')).toHaveTextContent('Start an outbound call')
    expect(screen.getByRole('status')).not.toHaveTextContent('explicit consent')
    expect(screen.getByRole('button', { name: 'Start call' })).toBeEnabled()
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(callbacks.handleKeyDown).toHaveBeenCalledTimes(1)
    fireEvent.submit(textarea.closest('form')!)
    expect(callbacks.handleSendMessage).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Start call' }))
    expect(callbacks.handleSendMessage).toHaveBeenCalledTimes(2)
  })

  it('blocks new voice submissions when an explicit opt-out is loaded after an eligible lead', () => {
    jest.mocked(useChannelSelector).mockReturnValue({ ...channelState(), selectedChannel: 'voice', availableChannels: ['voice'] })
    const callbacks = props()
    const lead = { ...consentedLead, voice_call_consent_status: 'unknown', voice_call_consent_at: null }
    const { rerender } = render(<ChatInput {...callbacks} leadData={lead} />)
    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'Keep this greeting' } })
    expect(screen.getByRole('button', { name: 'Start call' })).toBeEnabled()
    rerender(<ChatInput {...callbacks} leadData={{ ...lead, voice_call_consent_status: 'revoked' }} />)
    fireEvent.keyDown(textarea, { key: 'Enter' })
    fireEvent.submit(textarea.closest('form')!)
    expect(screen.getByRole('button', { name: 'Start call' })).toBeDisabled()
    expect(callbacks.handleKeyDown).not.toHaveBeenCalled()
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(textarea).toHaveValue('Keep this greeting')
  })

  it('does not block text-channel sends when outbound voice consent is missing', () => {
    const callbacks = props()
    render(<ChatInput {...callbacks} leadData={{ id: 'lead-1' }} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Text follow-up' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(callbacks.handleSendMessage).toHaveBeenCalledTimes(1)
  })

  it('blocks all public reply submission paths when the comment selection is unavailable', () => {
    const callbacks = props()
    const target = { id: 'comment-a', role: 'user' as const, text: 'Which size?', timestamp: new Date(), metadata: {
      source: 'comment', outstand_post_id: 'post-a', platform_comment_id: 'provider-comment',
    } }
    const selection = { options: [target], target: undefined, select: jest.fn() }
    const { rerender } = render(<ChatInput {...callbacks} commentReplySelection={selection} />)
    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'Size M' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    fireEvent.submit(textarea.closest('form')!)
    expect(screen.getByRole('button', { name: 'Reply publicly' })).toBeDisabled()
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(callbacks.handleKeyDown).not.toHaveBeenCalled()
    expect(screen.getByRole('combobox', { name: 'Comment to reply to' })).toBeInTheDocument()

    rerender(<ChatInput {...callbacks} commentReplySelection={{ ...selection, target }} />)
    expect(screen.getByRole('status')).toHaveTextContent('not a direct message')
    expect(screen.getByRole('button', { name: 'Reply publicly' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Reply publicly' }))
    expect(callbacks.handleSendMessage).toHaveBeenCalledTimes(1)
  })

  it('renders a compact latest-comment selector inside the text composer without submitting on selection', async () => {
    const callbacks = props()
    const { container } = render(<CommentComposer callbacks={callbacks} />)
    const textarea = screen.getByRole('textbox')
    const picker = screen.getByRole('combobox', { name: 'Comment to reply to' })
    const composer = container.querySelector('#tour-chat-input')

    expect(composer).toContainElement(textarea)
    expect(composer).toContainElement(picker)
    expect(picker).toHaveClass('h-8', 'rounded-full', 'bg-secondary', 'border-0', 'max-w-full')
    expect(picker).toHaveTextContent('Comment: Is it available?')
    expect(picker).toHaveAttribute('type', 'button')
    expect(textarea).toHaveStyle({ paddingBottom: '62px' })
    expect(screen.getByRole('button', { name: 'Reply publicly' })).toBeDisabled()

    fireEvent.change(textarea, { target: { value: 'Keep my draft' } })
    expect(screen.getByRole('button', { name: 'Reply publicly' })).toBeEnabled()
    fireEvent.keyDown(picker, { key: 'ArrowDown' })
    const original = await screen.findByRole('option', { name: /Which size\?/ })
    expect(original).toHaveTextContent('Summer collection · @our-store')
    expect(screen.getByRole('option', { name: /Is it available\?/ })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('listbox')).toHaveAttribute('data-side', 'top')
    fireEvent.keyDown(original, { key: 'Enter' })
    await waitFor(() => expect(picker).toHaveTextContent('Comment: Which size?'))
    expect(textarea).toHaveValue('Keep my draft')
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(callbacks.handleKeyDown).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Reply publicly' }))
    expect(callbacks.handleSendMessage).toHaveBeenCalledTimes(1)
  })

  it.each([
    { isLoading: true, isConversationReady: true },
    { isLoading: false, isConversationReady: false },
  ])('disables comment changes and sending while delivery is unavailable (%j)', availability => {
    render(<ChatInput {...props()} {...availability} message="Draft" commentReplySelection={{
      options: [firstComment], target: firstComment, select: jest.fn(),
    }} />)
    expect(screen.getByRole('combobox', { name: 'Comment to reply to' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reply publicly' })).toBeDisabled()
  })

  it('explains the empty comment state and keeps all sending paths blocked', () => {
    const callbacks = props()
    render(<ChatInput {...callbacks} commentReplySelection={{ options: [], target: undefined, select: jest.fn() }} />)
    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'Draft' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    fireEvent.submit(textarea.closest('form')!)
    expect(screen.getByRole('combobox', { name: 'Comment to reply to' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('No replyable comment is available. Open the original post to reply.')
    expect(screen.getByRole('button', { name: 'Reply publicly' })).toBeDisabled()
    expect(callbacks.handleSendMessage).not.toHaveBeenCalled()
    expect(callbacks.handleKeyDown).not.toHaveBeenCalled()
  })
})
function render(ui: ReactNode) {
  return rtlRender(ui, { wrapper: ({ children }) => <LocalizationProvider preferredLocale="en">{children}</LocalizationProvider> })
}
