import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { createClient } from '@/lib/supabase/client'
import { executeConversationQuery } from '@/app/services/conversations/conversation-read-error'

type CountKey = readonly ['pending-conversation-total', string, string]

async function readTotal(siteId: string, controller: AbortController) {
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    // One physical attempt. Replaying an aggregate after SQL statement timeout
    // repeats the database work; Retry and subsequent invalidations remain live.
    const { data: total } = await executeConversationQuery<number>(
      createClient().rpc('pending_conversation_count', { p_site_id: siteId }), controller.signal, 0,
    )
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
  const key = useMemo<CountKey | null>(() => siteId && actorId ? ['pending-conversation-total', siteId, actorId] : null, [siteId, actorId])
  const current = useRef(key)
  const pending = useRef<{ key: CountKey; controller: AbortController; request: Promise<number | null> } | null>(null)
  const queued = useRef<{ key: CountKey; request: Promise<void> } | null>(null)
  useLayoutEffect(() => {
    current.current = key
    return () => {
      current.current = null
      const previous = pending.current
      // Strict Mode reattaches the same scope in the same turn.
      void Promise.resolve().then(() => { if (current.current !== key) previous?.controller.abort() })
    }
  }, [key])
  const fetchCount = useCallback(() => {
    if (!key || current.current !== key) return null
    if (pending.current?.key === key) return pending.current.request
    const controller = new AbortController()
    const request = readTotal(siteId, controller).finally(() => {
      if (pending.current?.controller === controller) pending.current = null
    })
    pending.current = { key, controller, request }
    return request
  }, [key, siteId])
  const { data, error, isValidating } = useSWR(key, fetchCount, {
    keepPreviousData: false, shouldRetryOnError: false, revalidateOnFocus: false,
  })
  const { mutate } = useSWRConfig()
  const refreshPendingTotal = useCallback(async () => {
    if (!key || key !== current.current) return
    if (pending.current?.key === key) {
      // A write during an older snapshot needs a *new* read after it, not
      // parallel RPCs and not merely a join on a potentially stale count.
      if (queued.current?.key === key) return queued.current.request
      const request = pending.current.request.then(async () => {
        if (queued.current?.key === key) queued.current = null
        if (current.current === key) await mutate(key)
      })
      queued.current = { key, request }
      return request
    }
    await mutate(key)
  }, [key, mutate])
  return { pendingTotal: key && !error ? data : undefined, countError: !!key && (data === null || !!error), counting: isValidating, refreshPendingTotal }
}