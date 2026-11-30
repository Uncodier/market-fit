import { useLayoutEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import type { ConversationListItem } from '@/app/types/chat'
import type { UpdateConversations } from './useConversationRealtime'

export function useConversationListActions({
  siteId, selectedConversationId, onDeleteConversation, updateConversations, refreshConversations,
}: {
  siteId: string
  selectedConversationId?: string
  onDeleteConversation?: (id: string) => Promise<void>
  updateConversations: UpdateConversations
  refreshConversations: () => Promise<void>
}) {
  const router = useRouter()
  const selectedConversationIdRef = useRef(selectedConversationId)
  useLayoutEffect(() => { selectedConversationIdRef.current = selectedConversationId }, [selectedConversationId])
  const refreshList = useRef(refreshConversations)
  useLayoutEffect(() => { refreshList.current = refreshConversations }, [refreshConversations])
  const liveSite = useRef<string | null>(siteId)
  useLayoutEffect(() => {
    liveSite.current = siteId
    return () => { liveSite.current = null }
  }, [siteId])
  const [renameModalOpen, setRenameModalOpen] = useState(false)
  const [currentConversation, setCurrentConversation] = useState<ConversationListItem | null>(null)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [conversationToDelete, setConversationToDelete] = useState<ConversationListItem | null>(null)
  const [isAcceptingAll, setIsAcceptingAll] = useState(false)
  const [isRejectingAll, setIsRejectingAll] = useState(false)

  const deleteConversation = async (conversationId: string) => {
    try {
      // Keep the list visible during explicit actions.
      
      // Call the Supabase client to delete the conversation
      const supabase = createClient();
      
      // First delete related messages
      const { error: messagesError } = await supabase
        .from('messages')
        .delete()
        .eq('conversation_id', conversationId);
        
      if (messagesError) {
        console.error("Error deleting messages:", messagesError);
        return;
      }
      
      // Then delete the conversation
      const { error: conversationError } = await supabase
        .from('conversations')
        .delete()
        .eq('id', conversationId);
        
      if (conversationError) {
        console.error("Error deleting conversation:", conversationError);
        return;
      }
      
      // If the parent component provided a delete handler, call it
      if (onDeleteConversation) {
        await onDeleteConversation(conversationId);
      }
      
      // Remove from local state without reloading.
      updateConversations(prevConversations => 
        prevConversations.filter(conv => conv.id !== conversationId)
      );
      console.log(`🔍 DEBUG: Conversation ${conversationId} removed from state directly`);
      
      // If the deleted conversation was selected, redirect to the chat list
      if (selectedConversationIdRef.current === conversationId) {
        router.push('/chat');
      }
    } catch (error) {
      console.error("Error in deleteConversation:", error);
    } finally {
      // Leave the list loading state unchanged.
    }
  };

  // Archive an existing conversation.
  const archiveConversation = async (conversationId: string) => {
    try {
      // Keep the list visible during explicit actions.
      
      const supabase = createClient();
      
      // Persist the archived flag.
      const { error } = await supabase
        .from('conversations')
        .update({ is_archived: true })
        .eq('id', conversationId);
        
      if (error) {
        console.error("Error archiving conversation:", error);
        return;
      }
      
      // Update local state without reloading.
      updateConversations(prevConversations => 
        prevConversations.filter(conv => conv.id !== conversationId)
      );
      console.log(`🔍 DEBUG: Archived conversation ${conversationId} removed from state directly`);
      
      // If the archived conversation was selected, redirect to the chat list
      if (selectedConversationIdRef.current === conversationId) {
        router.push('/chat');
      }
    } catch (error) {
      console.error("Error in archiveConversation:", error);
    } finally {
      // Leave the list loading state unchanged.
    }
  };

  // Open the rename modal.
  const openRenameModal = (conversation: ConversationListItem) => {
    setCurrentConversation(conversation);
    setRenameModalOpen(true);
  };
  
  // Apply a manually edited title to local state.
  const handleDirectTitleUpdate = (conversationId: string, newTitle: string) => {
    // Keep the list visible.
    
    updateConversations(prevConversations => 
      prevConversations.map(conv => 
        conv.id === conversationId 
          ? { ...conv, title: newTitle } 
          : conv
      )
    );
    console.log(`🔍 DEBUG: Conversation ${conversationId} title updated directly in state to "${newTitle}"`);
  };
  
  // Open the delete confirmation modal.
  const openDeleteModal = (conversation: ConversationListItem) => {
    setConversationToDelete(conversation);
    setDeleteModalOpen(true);
  };

  // The database chooses all eligible workspace rows. Never enumerate IDs from
  // the list, or dispatch one browser event per affected conversation.
  const bulkInFlight = useRef(false)
  const moderateAll = async (action: 'accept' | 'reject') => {
    if (!siteId || bulkInFlight.current) return
    bulkInFlight.current = true
    const setBusy = action === 'accept' ? setIsAcceptingAll : setIsRejectingAll
    setBusy(true)
    const selected = selectedConversationIdRef.current
    try {
      const body = action === 'reject' && selected && !selected.startsWith('new-')
        ? { siteId, selectedConversationId: selected } : { siteId }
      const response = await fetch(`/api/conversations/${action}-all-pending`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      const result = await response.json()
      if (liveSite.current !== siteId) return
      if (!response.ok || !result.success) {
        toast.error(result.error || `Failed to ${action} pending messages`)
        return
      }
      if (action === 'reject' && result.selectedConversationDeleted && selected === selectedConversationIdRef.current) {
        router.push('/chat')
      }
      if (action === 'accept' && result.updatedCount) toast.success(`Accepted ${result.updatedCount} pending messages`)
      else if (action === 'reject' && result.deletedMessages) {
        toast.success(`Rejected ${result.deletedMessages} unsent messages. Deleted ${result.deletedConversations} empty conversations.`)
      } else toast.info(`No messages to ${action}`)
      // Refresh even after a no-op: another moderator may have acted first.
      await refreshList.current().catch(() => undefined)
    } catch {
      if (liveSite.current === siteId) toast.error(`Failed to ${action} pending messages`)
    } finally {
      bulkInFlight.current = false
      setBusy(false)
    }
  }
  const handleAcceptAllPending = () => moderateAll('accept')
  const handleRejectAllPending = () => moderateAll('reject')

  return {
    renameModalOpen, setRenameModalOpen, currentConversation,
    deleteModalOpen, setDeleteModalOpen, conversationToDelete,
    isAcceptingAll, isRejectingAll, deleteConversation, archiveConversation,
    openRenameModal, handleDirectTitleUpdate, openDeleteModal,
    handleAcceptAllPending, handleRejectAllPending,
  }
}
