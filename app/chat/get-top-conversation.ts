import { ConversationListItem } from "@/app/types/chat"

/**
 * Returns the conversation shown at the top of the chat list:
 * non-pending conversations first, preserving list order within each group.
 */
export function getTopConversation(
  conversations: ConversationListItem[]
): ConversationListItem | undefined {
  return conversations.find((conversation) => conversation.status !== "pending") ?? conversations[0]
}

export function hasValidConversationSelection(selectedConversationId?: string): boolean {
  return Boolean(selectedConversationId && !selectedConversationId.startsWith("new-"))
}
