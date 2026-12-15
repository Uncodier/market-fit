import { ChatMessage } from "@/app/types/chat"
import { SenderProfile } from "./resolveTeamMemberSender"
import type { ParticipantIdentity } from "@/lib/chat/participant-identity"

export type ProcessedChatMessage = ChatMessage & {
  isCurrentUserMessage: boolean
  isRightAligned: boolean
}

export interface ChatMessagesProps {
  internalReview?: boolean
  readOnly?: boolean
  chatMessages: ChatMessage[]
  isLoadingMessages: boolean
  historyReadFailure?: { retrying: boolean; retry: () => void }
  isAgentResponding: boolean
  isTransitioningConversation?: boolean
  messagesEndRef: React.RefObject<HTMLDivElement | null>
  containerRef?: React.RefObject<HTMLDivElement | null>
  agentId: string
  agentName: string
  isAgentOnlyConversation: boolean
  isLead: boolean
  leadData: { id?: string; lead_id?: string; name?: string; avatarUrl?: string | null; assignee?: SenderProfile | null } | null
  participantIdentity?: ParticipantIdentity
  conversationId?: string
  conversationCustomData?: unknown
  conversationChannel?: string | null
  channelBlockReasons?: Readonly<Record<string, string>>
  onRetryMessage?: (failedMessage: ChatMessage) => Promise<void>
  onMessagesUpdate?: (messages: ChatMessage[]) => void
  isChatListCollapsed?: boolean
}

export interface MessageRowActions {
  retryBlockReason?: string
  readOnly?: boolean
  onEdit: (message: ChatMessage) => void
  onDelete: (message: ChatMessage) => Promise<void>
  onAccept: (message: ChatMessage) => Promise<void>
  onUndoAccept: (message: ChatMessage) => Promise<void>
  onRetry?: (message: ChatMessage) => Promise<void>
  deletingMessageId: string | null
  acceptingMessageId: string | null
  acceptedActionsMessageIds: Set<string>
}

export interface MessageIdentityContext {
  participantIdentity?: ParticipantIdentity
  currentUserId?: string
  currentUserName?: string
  currentUserAvatar?: string
  userDataCache: Record<string, SenderProfile>
  agentDataCache: Record<string, { name: string; avatar_url?: string | null }>
}
