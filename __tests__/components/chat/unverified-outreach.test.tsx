import { render, screen } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { ChatAgentMessageRow } from '@/app/components/chat/ChatAgentMessageRow'
import { MessageStatus } from '@/app/components/chat/chat-message-status'
import type { ChatMessage } from '@/app/types/chat'

jest.mock('@/app/context/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: false }) }))
jest.mock('@/app/components/chat/ChatResponseActions', () => ({ ChatResponseActions: () => null }))
jest.mock('@/app/components/chat/chat-message-content', () => ({ ChatMessageContent: () => null }))

const actions = { onEdit: jest.fn(), onDelete: jest.fn(), onAccept: jest.fn(), onUndoAccept: jest.fn(), onRetry: jest.fn(),
  deletingMessageId: null, acceptingMessageId: null, acceptedActionsMessageIds: new Set(['row']) }

it.each(['accepted', 'unverified'] as const)('shows a read-only Spanish status despite stale approval and failed command (%s)', status => {
  const message: ChatMessage = { id: 'row', role: 'assistant', text: 'Proposal', timestamp: new Date(), metadata: {
    status, command_status: 'failed', outreach_delivery: { state: 'dispatching' }, outreach_deferred_reason: 'delivery_uncertain',
  } }
  const { rerender } = render(<LocalizationProvider preferredLocale="es">
    <ChatAgentMessageRow message={{ ...message, isCurrentUserMessage: false, isRightAligned: false }} index={0} agentId="a"
      agentName="Agent" hasAssignee={false} leadData={null} isDarkMode={false} identity={{ userDataCache: {}, agentDataCache: {} }} actions={actions} />
  </LocalizationProvider>)
  expect(screen.getByRole('status')).toHaveTextContent('No verificado')
  expect(screen.queryByRole('button')).toBeNull()
  rerender(<LocalizationProvider preferredLocale="en"><MessageStatus message={message} onRetry={actions.onRetry} /></LocalizationProvider>)
  expect(screen.getByRole('status')).toHaveTextContent('Unverified')
  expect(screen.queryByRole('button')).toBeNull()
})
