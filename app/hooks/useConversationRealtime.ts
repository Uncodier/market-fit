import { useEffect, useLayoutEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useSWRConfig } from 'swr'
import { createClient } from '@/lib/supabase/client'
import { buildConversationListItems } from '@/app/services/conversations/conversation-list-items'
import type { ConversationListRow } from '@/app/services/conversations/conversation-list-query'
import type { ConversationListItem } from '@/app/types/chat'
import { createRealtimeInvalidation } from '@/app/orders/hooks/realtime-invalidation'

export type UpdateConversations = (updater: (previous: ConversationListItem[]) => ConversationListItem[]) => void
type ConversationPayload = { new: Record<string, unknown>; old: { id?: string } }
type RealtimeRow = ConversationListRow & { is_archived?: boolean; last_message?: string }
type ListChange = { kind: 'refresh' } | { kind: 'remove'; id: string } | { kind: 'upsert'; row: RealtimeRow; insert: boolean }
const QUIET_MS = 250

export function useConversationRealtime({
  siteId, selectedConversationId, updateConversations, refreshConversations, refreshPendingTotal, onLoadConversations, filtered = false,
}: {
  siteId: string
  selectedConversationId?: string
  updateConversations: UpdateConversations
  refreshConversations: () => Promise<void>
  refreshPendingTotal?: () => void | Promise<void>
  onLoadConversations?: (refresh: () => Promise<void>) => void
  filtered?: boolean
}) {
  const router = useRouter()
  const { mutate } = useSWRConfig()
  const selectedId = useRef(selectedConversationId)
  useLayoutEffect(() => { selectedId.current = selectedConversationId }, [selectedConversationId])

  // A filter or selection change must not discard a queued site-wide count read.
  const count = useRef<ReturnType<typeof createRealtimeInvalidation> | null>(null)
  useEffect(() => {
    if (!siteId || !refreshPendingTotal) return
    count.current = createRealtimeInvalidation(refreshPendingTotal)
    return () => {
      count.current?.dispose()
      count.current = null
    }
  }, [siteId, refreshPendingTotal])

  useEffect(() => {
    onLoadConversations?.(refreshConversations)
  }, [onLoadConversations, refreshConversations])

  useEffect(() => {
    if (!siteId) return
    const supabase = createClient()
    let active = true
    const controller = new AbortController()
    let pending: ListChange | undefined
    let headerId: string | undefined
    const invalidation = createRealtimeInvalidation(async () => {
      const change = pending
      pending = undefined
      // Refresh the header's site-scoped read, never write or sync with the provider on view.
      if (headerId && headerId === selectedId.current) void mutate(['lead-data', headerId, siteId])
      headerId = undefined
      if (!change) return
      if (change.kind === 'refresh') return refreshConversations()
      if (change.kind === 'remove') {
        updateConversations(previous => previous.filter(item => item.id !== change.id))
        return
      }
      const { row, insert } = change
      try {
        // Use the same identity and moderation mapping as initial load and pagination.
        const [item] = await buildConversationListItems(supabase, [row], controller.signal)
        item.lastMessage = item.lastMessage ?? row.last_message
        if (!active) return
        updateConversations(previous => {
          const exists = previous.some(conversation => conversation.id === item.id)
          if (!exists) return insert ? [item, ...previous] : previous
          return previous.map(conversation => conversation.id === item.id
            ? { ...conversation, ...item, lastMessage: item.lastMessage ?? conversation.lastMessage }
            : conversation)
        })
      } catch {
        if (active) await refreshConversations()
      }
    })

    const enqueue = (change: ListChange) => {
      // Keep at most one payload. For a burst, reload the bounded current page
      // instead of enriching every affected ID (including rows never loaded).
      pending = pending ? { kind: 'refresh' } : change
      invalidation.request(QUIET_MS)
      count.current?.request(QUIET_MS)
    }
    const update = (row: RealtimeRow, insert: boolean) => {
      if (!row.id || !active) return
      if (row.id === selectedId.current) headerId = row.id
      if (row.is_archived) enqueue({ kind: 'remove', id: row.id })
      else if (filtered) enqueue({ kind: 'refresh' }) // The raw row cannot prove filter membership.
      else enqueue({ kind: 'upsert', row, insert })
    }

    try {
      const channel = supabase.channel(`conversations-${siteId}`, { config: { broadcast: { self: false } } })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations', filter: `site_id=eq.${siteId}` },
          (payload: ConversationPayload) => update(payload.new as unknown as RealtimeRow, false))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversations', filter: `site_id=eq.${siteId}` },
          (payload: ConversationPayload) => update(payload.new as unknown as RealtimeRow, true))
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'conversations', filter: `site_id=eq.${siteId}` },
          (payload: ConversationPayload) => {
            const id = payload.old.id
            if (!active || !id) return
            enqueue({ kind: 'remove', id })
            if (headerId === id) headerId = undefined
            if (selectedId.current === id) {
              // Desktop auto-select runs after navigation; never offer the just-deleted row.
              updateConversations(previous => previous.filter(item => item.id !== id))
              router.push('/chat')
            }
          })
        .subscribe()

      return () => {
        active = false
        controller.abort()
        invalidation.dispose()
        void supabase.removeChannel(channel)
      }
    } catch {
      // Keep the normal list read usable if realtime is unavailable.
      active = false
      controller.abort()
      invalidation.dispose()
      console.warn('Conversation realtime is unavailable')
    }
  }, [siteId, updateConversations, refreshConversations, filtered, router, mutate])
}