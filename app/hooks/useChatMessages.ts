import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { DEFAULT_READ_RETRIES } from '@/lib/http/interactive-read-policy'
import { ChatMessage } from '@/app/types/chat'
import { getConversationMessages } from '@/app/services/getConversationMessages.client'
import { createClient } from '@/lib/supabase/client'
import { coerceDate } from '@/app/utils/coerce-date'
import { useAuthContext } from '@/app/components/auth/auth-provider'
import { createRealtimeInvalidation } from '@/app/orders/hooks/realtime-invalidation'
import { ChatMessageReadCancelled, createChatMessageRead } from './chat-message-read'

function normalizeChatMessage(message: ChatMessage): ChatMessage {
  return {
    ...message,
    timestamp: coerceDate(message.timestamp),
  }
}

function normalizeChatMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map(normalizeChatMessage)
}

type Reader = ReturnType<typeof createChatMessageRead<ChatMessage[]>>
// SWR may keep an in-flight promise across unmounts. Its reader must have the same scope.
const readersByCache = new WeakMap<object, Map<string, Reader>>()

function getReader(cache: object, identity: string, conversationId: string) {
  let readers = readersByCache.get(cache)
  if (!readers) {
    readers = new Map()
    readersByCache.set(cache, readers)
  }
  const existing = readers.get(identity)
  if (existing) return existing
  const reader = createChatMessageRead(async signal => {
    const rawMessages = await getConversationMessages(conversationId, { signal })
    const seen = new Set<string>()
    return normalizeChatMessages(rawMessages.filter(message => {
      if (!message.id || seen.has(message.id)) return false
      seen.add(message.id)
      return true
    }))
  }, () => {
    if (readers.get(identity) === reader) readers.delete(identity)
  })
  readers.set(identity, reader)
  return reader
}

export function useChatMessages(
  conversationId: string,
  agentId: string,
  agentName: string,
  isAgentOnlyConversation: boolean
) {
  const [isAgentResponding, setIsAgentResponding] = useState(false)
  const { user } = useAuthContext()
  const { cache } = useSWRConfig()
  const identity = JSON.stringify([user?.id || 'anonymous', conversationId])
  const reader = useCallback(() => getReader(cache, identity, conversationId), [cache, identity, conversationId])
  // The callback identifies this visit, so saved callbacks from the first A cannot mutate the next A.
  const identityRef = useRef<typeof reader | null>(null)
  useLayoutEffect(() => {
    identityRef.current = reader
    const release = conversationId && !conversationId.startsWith('new-') ? reader().retain() : undefined
    return () => { identityRef.current = null; release?.() }
  }, [reader, conversationId])
  const invalidationRef = useRef<ReturnType<typeof createRealtimeInvalidation> | null>(null)

  const swrKey = conversationId && !conversationId.startsWith('new-')
    ? ['chat-messages', user?.id || 'anonymous', conversationId]
    : null

  const { data: chatMessagesData, error, isLoading: isSwrLoading, isValidating: isValidatingMessages, mutate } = useSWR(
    swrKey,
    () => reader().read(),
    {
      keepPreviousData: false, revalidateOnFocus: false, revalidateOnReconnect: false,
      shouldRetryOnError: error => !(error instanceof ChatMessageReadCancelled) && error?.code !== '42501',
      errorRetryCount: DEFAULT_READ_RETRIES, errorRetryInterval: 5000,
    }
  )

  const chatMessages = useMemo(() => {
    if (conversationId?.startsWith('new-')) return []
    return normalizeChatMessages(chatMessagesData || [])
  }, [chatMessagesData, conversationId])
  const isLoadingMessages = isSwrLoading && chatMessagesData === undefined && !conversationId.startsWith('new-')
  const isTransitioningConversation = isLoadingMessages

  const setChatMessages = useCallback((updater: React.SetStateAction<ChatMessage[]>) => {
    if (identityRef.current !== reader) return
    mutate((current = []) => {
      const next = typeof updater === 'function' ? updater(current) : updater
      return normalizeChatMessages(next)
    }, false)
  }, [reader, mutate])

  const syncMessages = useCallback(async () => {
    if (identityRef.current !== reader || !conversationId || conversationId.startsWith('new-')) return
    await mutate()
  }, [reader, conversationId, mutate])

  const clearMessagesForTransition = useCallback(() => {
    // SWR cache handles transitions; keep API for callers without forcing skeleton when cached.
  }, [])

  useEffect(() => {
    if (!conversationId || conversationId.startsWith('new-')) {
      return
    }
    let active = true
    let channel: { unsubscribe: () => unknown } | null = null
    let status = 'INIT'
    const owns = () => active && identityRef.current === reader
    const invalidation = createRealtimeInvalidation(() => owns() ? mutate() : undefined)
    invalidationRef.current = invalidation
    const supabase = createClient()
    const disconnect = () => {
      const previous = channel
      channel = null
      try { void previous?.unsubscribe() } catch { /* Already closed. */ }
    }
    const connect = () => {
      if (!owns()) return
      disconnect()
      status = 'SUBSCRIBING'
      channel = supabase.channel(`messages-${conversationId}`)
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}`,
        }, (payload: { eventType: string }) => {
          if (owns()) invalidation.request(payload.eventType === 'INSERT' ? 300 : 500)
        }).subscribe((nextStatus: string) => { if (owns()) status = nextStatus })
    }
    // SWR owns the initial read; subscribing must not issue another startup read.
    connect()
    const recover = () => {
      if (!owns() || status === 'SUBSCRIBED' || status === 'SUBSCRIBING') return
      if (supabase.realtime?.isConnected?.() === true) connect()
    }
    const focus = () => {
      if (!owns()) return
      invalidation.request(0)
      recover()
    }
    const interval = setInterval(recover, 10_000)
    window.addEventListener('focus', focus)
    window.addEventListener('online', focus)
    return () => {
      active = false
      clearInterval(interval)
      window.removeEventListener('focus', focus)
      window.removeEventListener('online', focus)
      invalidation.dispose()
      if (invalidationRef.current === invalidation) invalidationRef.current = null
      disconnect()
    }
  }, [conversationId, mutate, reader])

  const loadMessages = useCallback(async () => {
    if (identityRef.current === reader) invalidationRef.current?.request(0)
  }, [reader])

  return {
    chatMessages,
    setChatMessages,
    isLoadingMessages,
    isValidatingMessages,
    isAgentResponding,
    setIsAgentResponding,
    isTransitioningConversation,
    syncMessages,
    reloadMessages: loadMessages,
    clearMessagesForTransition,
    messageReadError: error instanceof ChatMessageReadCancelled ? undefined : error,
  }
}
