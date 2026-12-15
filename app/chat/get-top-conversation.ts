import { ConversationListItem } from "@/app/types/chat"

/**
 * Returns the default desktop selection: the first non-pending conversation,
 * or the first pending conversation if there are no others.
 */
export function getTopConversation(
  conversations: ConversationListItem[]
): ConversationListItem | undefined {
  return conversations.find((conversation) => conversation.status !== "pending") ?? conversations[0]
}

export function hasValidConversationSelection(selectedConversationId?: string): boolean {
  return Boolean(selectedConversationId && !selectedConversationId.startsWith("new-"))
}
