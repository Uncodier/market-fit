import { useCallback } from 'react'
import useSWR from 'swr'
import { createClient } from '@/lib/supabase/client'
import { readConversationQuery } from '@/app/services/conversations/conversation-read-error'

type CountKey = readonly ['pending-conversation-total', string, string]

async function readTotal([, siteId]: CountKey) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    const total = await readConversationQuery<number>(createClient().rpc('pending_conversation_count', { p_site_id: siteId }), controller.signal)
    return typeof total === 'number' && Number.isSafeInteger(total) && total >= 0 ? total : null
  } catch {
    // Do not display a previous total, or turn an unavailable count into zero.
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Independent of the paginated list: changing page, search or filter does not
// change which conversations the workspace-wide moderation buttons act on.
export function usePendingConversationTotal(siteId: string, actorId?: string) {
  const key: CountKey | null = siteId && actorId ? ['pending-conversation-total', siteId, actorId] : null
  const { data, error, mutate, isValidating } = useSWR(key, readTotal, {
    keepPreviousData: false, shouldRetryOnError: false, revalidateOnFocus: false,
  })
  const refreshPendingTotal = useCallback(async () => { await mutate() }, [mutate])
  return { pendingTotal: key && !error ? data : undefined, countError: !!key && (data === null || !!error), counting: isValidating, refreshPendingTotal }
}