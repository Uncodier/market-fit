import { createClient } from '@/lib/supabase/client'
import { hintRobotRead } from '@/lib/supabase/robot-read'
import { retryTransient } from '@/lib/http/transient-retry'
import { canRetryInForeground } from '@/lib/swr/retry-policy'
import type { InstanceLog } from '../types'
import { visibleHistoryFilter } from '../log-provenance'

export const HISTORY_PAGE_SIZE = 100
export const HISTORY_READ_TIMEOUT_MS = 15_000
const STATEMENT_BUDGET_MS = 8_000
const HISTORY_FIELDS = [
  'id', 'instance_id', 'site_id', 'user_id', 'trusted_user_action', 'log_type', 'level',
  'message', 'details', 'tool_name', 'parent_log_id', 'created_at', 'details_deferred',
].join(', ')

export class InstanceHistoryError extends Error {
  constructor(readonly kind: 'timeout' | 'unavailable' | 'denied', readonly status: number) {
    super('Could not load the conversation history.')
  }
}

/** RLS remains authoritative. Only a successful, decoded page may mean empty history. */
export async function readInstanceHistoryPage(siteId: string, instanceId: string, before?: Pick<InstanceLog, 'created_at' | 'id'>,
  isCurrent: () => boolean = () => true): Promise<InstanceLog[]> {
  const controller = new AbortController()
  const deadline = Date.now() + HISTORY_READ_TIMEOUT_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    let attempted = false
    const read = async () => {
      if (attempted && !isCurrent()) throw new InstanceHistoryError('unavailable', 409)
      attempted = true
      let query = createClient().from('instance_log_history').select(HISTORY_FIELDS)
        .eq('site_id', siteId).eq('instance_id', instanceId).or(visibleHistoryFilter)
      hintRobotRead(query, instanceId)
      if (before) query = query.or(`created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`)
      const { data, error, status } = await query.order('created_at', { ascending: false }).order('id', { ascending: false })
        .abortSignal(controller.signal).limit(HISTORY_PAGE_SIZE)
      if (status === 401 || status === 403 || error?.code === '42501') throw new InstanceHistoryError('denied', 403)
      if (error?.code === '57014') throw new InstanceHistoryError('timeout', status || 500)
      if (error || !Array.isArray(data)) throw new InstanceHistoryError('unavailable', status || 503)
      return data as InstanceLog[]
    }
    // The SDK handles transport retries, but not a PostgreSQL statement timeout. Share
    // one deadline across the initial GET and at most one retry of that specific error.
    const data = await Promise.race([retryTransient(read, {
      maxRetries: before ? 0 : 1, signal: controller.signal,
      shouldRetry: e => e instanceof InstanceHistoryError && e.kind === 'timeout' &&
        deadline - Date.now() >= STATEMENT_BUDGET_MS + 400 && isCurrent() && canRetryInForeground(),
    }), new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new InstanceHistoryError('timeout', 408))
        controller.abort()
      }, HISTORY_READ_TIMEOUT_MS)
    })])
    const seen = new Set<string>()
    return data.slice().reverse().filter(log => {
      if (seen.has(log.id)) return false
      seen.add(log.id)
      return true
    })
  } finally {
    clearTimeout(timer)
  }
}