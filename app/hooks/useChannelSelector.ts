import { useState, useEffect, useMemo, useCallback, useRef } from "react"
import { useSite } from "@/app/context/SiteContext"
import { getEnabledSiteChannels, normalizeChannel } from "@/lib/site-channels"
import { recipientBlockKey } from '@/lib/chat/recipient-eligibility'

type Channel = 'web' | 'email' | 'whatsapp' | 'instagram' | 'messenger' | 'sms' | 'telegram' | 'voice' | 'website_chat' | string


interface UseChannelSelectorProps {
  conversationId?: string
  leadData?: {
    id: string
    email?: string
    phone?: string
    social_networks?: Record<string, unknown> | null
  } | null
  isAgentOnlyConversation?: boolean
  defaultChannel?: Channel
  verifiedChannel?: Channel
  channelBlockReasons?: Readonly<Record<string, string>>
  onChannelCommitted?: (channel: string) => void
}

interface UseChannelSelectorReturn {
  selectedChannel: Channel
  setSelectedChannel: (channel: Channel) => void
  availableChannels: Channel[]
  displayChannels?: Channel[]
  isUpdatingChannel?: boolean
  channelLoadError?: string
  retryChannelLoad?: () => void
}

export function useChannelSelector({
  conversationId,
  leadData,
  isAgentOnlyConversation = false,
  defaultChannel = 'web', verifiedChannel, channelBlockReasons, onChannelCommitted
}: UseChannelSelectorProps): UseChannelSelectorReturn {
  const { currentSite } = useSite()
  const [selection, setSelection] = useState<{ id?: string; channel: Channel }>()
  const hasVerifiedChannel = verifiedChannel !== undefined
  const selectedChannel = verifiedChannel ?? (selection && selection.id === conversationId ? selection.channel
    : conversationId?.startsWith('new-') ? 'web' : defaultChannel)
  const [updatingOperations, setUpdatingOperations] = useState<Record<string, number>>({})
  const operationCounter = useRef(0)
  const pendingOperations = useRef(new Map<string, number>())
  const isUpdatingChannel = Boolean(conversationId && updatingOperations[conversationId] !== undefined)
  const [loadedConversationId, setLoadedConversationId] = useState<string>()
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [loadFailure, setLoadFailure] = useState<{ conversationId: string; message: string }>()
  const channelLoadError = !hasVerifiedChannel && loadFailure?.conversationId === conversationId ? loadFailure?.message : undefined
  const retryChannelLoad = useCallback(() => {
    setLoadFailure(undefined)
    setLoadedConversationId(undefined)
    setLoadAttempt(value => value + 1)
  }, [])
  const activeConversationRef = useRef(conversationId)
  useEffect(() => {
    activeConversationRef.current = conversationId
    return () => { activeConversationRef.current = undefined }
  }, [conversationId])

  // Log channel selection for diagnostics.
  console.log(`[useChannelSelector] Hook called - conversationId: ${conversationId}, selectedChannel: ${selectedChannel}`)

  const configured = useMemo(() => isAgentOnlyConversation ? ['web']
    : ['web', ...getEnabledSiteChannels(currentSite).filter(c => c !== 'web')], [currentSite, isAgentOnlyConversation])
  const availableChannels = useMemo(() => configured.filter(channel => channel === 'web' || !(channelBlockReasons
    ? channelBlockReasons[channel] : recipientBlockKey(channel, { lead: leadData }))), [configured, channelBlockReasons, leadData])
  // A disabled or historical route stays visible without becoming selectable.
  const displayChannels = isAgentOnlyConversation || configured.includes(selectedChannel) ? configured : [...configured, selectedChannel]

  // Enhanced setSelectedChannel with database update
  const setSelectedChannel = useCallback(async (channel: Channel) => {
    // Only update if the channel is available and different
    if (!availableChannels.includes(channel) || channel === selectedChannel
      || (conversationId && pendingOperations.current.has(conversationId))) {
      return
    }

    // If we have a valid conversation ID (not new conversation), update database
    if (conversationId && !conversationId.startsWith("new-")) {
      const token = ++operationCounter.current
      pendingOperations.current.set(conversationId, token)
      setUpdatingOperations(current => ({ ...current, [conversationId]: token }))
      
      try {
        const { createClient } = await import("@/lib/supabase/client")
        const supabase = createClient()
        
        // Update both the direct channel field and custom_data for backward compatibility
        const { data: existingConversation, error: fetchError } = await supabase
          .from("conversations")
          .select("custom_data")
          .eq("id", conversationId)
          .single()

        if (activeConversationRef.current !== conversationId) return

        if (fetchError) {
          console.error("Error fetching conversation for channel update:", fetchError)
          return
        }

        const existingCustomData = existingConversation?.custom_data || {}
        const updatedCustomData = {
          ...existingCustomData,
          channel: channel
        }

        // Update both channel field and custom_data
        const { error: updateError } = await supabase
          .from("conversations")
          .update({ 
            channel: channel,
            custom_data: updatedCustomData,
            updated_at: new Date().toISOString()
          })
          .eq("id", conversationId)

        if (activeConversationRef.current !== conversationId) return

        if (updateError) {
          console.error("Error updating conversation channel:", updateError)
          return
        }

        console.log(`✅ Successfully updated conversation ${conversationId} channel to ${channel}`)
        
        // Update local state only after successful database update
        setSelection({ id: conversationId, channel })
        onChannelCommitted?.(channel)
        
      } catch (error) {
        console.error("Unexpected error updating conversation channel:", error)
      } finally {
        if (pendingOperations.current.get(conversationId) === token) pendingOperations.current.delete(conversationId)
        // Completing A while viewing B must release A without clearing B's newer operation.
        setUpdatingOperations(current => {
          if (current[conversationId] !== token) return current
          const next = { ...current }
          delete next[conversationId]
          return next
        })
      }
    } else {
      // For new conversations, just update local state
      setSelection({ id: conversationId, channel })
    }
  }, [availableChannels, selectedChannel, conversationId, onChannelCommitted])

  // Get conversation's channel from database - run immediately when conversationId is available
  useEffect(() => {
    console.log(`[loadChannelEffect] conversationId: ${conversationId}`)
    
    // Skip if no conversation ID or it's a new conversation
    if (hasVerifiedChannel || !conversationId || conversationId.startsWith("new-")) {
      console.log(`[loadChannelEffect] Skipping - no conversation or new conversation`)
      return
    }

    console.log(`[loadChannelEffect] Processing conversation ${conversationId} (always load)`)
    let isCancelled = false

    async function getConversationChannel() {
      const fail = () => {
        if (!isCancelled) setLoadFailure({ conversationId: conversationId!,
          message: 'Unable to verify the conversation channel. Retry before sending.' })
      }
      try {
        console.log(`[getConversationChannel] Loading channel for conversation: ${conversationId}`)
        
        const { createClient } = await import("@/lib/supabase/client")
        const supabase = createClient()
        
        const { data: conversation, error } = await supabase
          .from("conversations")
          .select("custom_data, channel")
          .eq("id", conversationId)
          .single()
          
        console.log(`[getConversationChannel] DB response for ${conversationId}:`, {
          conversation,
          error,
          isCancelled
        })
          
        // Don't update state if component was unmounted or conversation changed
        if (isCancelled || error || !conversation) {
          if (error) console.error("Error fetching conversation channel:", error)
          if (!isCancelled) fail()
          return
        }
        
        // Check the direct channel field first, then custom_data
        let conversationChannel: Channel = 'web'
        
        if (conversation.channel) {
          conversationChannel = conversation.channel as Channel
          console.log(`[getConversationChannel] Found channel in direct field: ${conversationChannel}`)
        } else if (conversation.custom_data?.channel) {
          conversationChannel = conversation.custom_data.channel as Channel
          console.log(`[getConversationChannel] Found channel in custom_data: ${conversationChannel}`)
        } else {
          console.log(`[getConversationChannel] No channel found in DB, defaulting to: ${conversationChannel}`)
        }
        
        // Normalize channels like website_chat to web, twitter to x
        conversationChannel = normalizeChannel(conversationChannel)
        
        console.log(`📺 Channel loaded from conversation ${conversationId}: ${conversationChannel}`)
        
        // Set the channel from database
        setSelection({ id: conversationId, channel: conversationChannel })
        setLoadedConversationId(conversationId)
        setLoadFailure(undefined)
      } catch (error) {
        if (!isCancelled) {
          console.error("Error getting conversation channel:", error)
          fail()
        }
      }
    }

    getConversationChannel()

    // Cleanup function to cancel the request if conversation changes
    return () => {
      isCancelled = true
    }
  }, [conversationId, hasVerifiedChannel, loadAttempt])

  // Log current channel status for debugging
  useEffect(() => {
    console.log(`📺 Channel status:`, {
      selectedChannel,
      availableChannels,
      conversationId,
      isChannelAvailable: availableChannels.includes(selectedChannel)
    })
  }, [selectedChannel, availableChannels, conversationId])



  return {
    selectedChannel,
    setSelectedChannel,
    availableChannels,
    channelLoadError,
    displayChannels,
    retryChannelLoad,
    isUpdatingChannel: isUpdatingChannel || Boolean(channelLoadError)
      || Boolean(!hasVerifiedChannel && conversationId && !conversationId.startsWith('new-') && loadedConversationId !== conversationId)
  }
} 