import { createClient } from '@/lib/supabase/client'
import type { InstanceLog } from '../types'

export const HISTORY_PAGE_SIZE = 100
export const HISTORY_READ_TIMEOUT_MS = 15_000
export const INSTANCE_LOG_FIELDS = [
  'id', 'instance_id', 'site_id', 'user_id', 'trusted_user_action', 'log_type', 'level',
  'message', 'details', 'tool_name', 'tool_args', 'tool_result', 'screenshot_base64', 'parent_log_id', 'created_at',
].join(', ')

export class InstanceHistoryError extends Error {
  constructor(readonly kind: 'timeout' | 'unavailable' | 'denied', readonly status: number) {
    super('Could not load the conversation history.')
  }
}

/** RLS remains authoritative. Only a successful, decoded page may mean empty history. */
export async function readInstanceHistoryPage([, siteId, instanceId]: readonly [string, string, string]): Promise<InstanceLog[]> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const query = createClient().from('instance_logs').select(INSTANCE_LOG_FIELDS)
      .eq('site_id', siteId).eq('instance_id', instanceId)
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .abortSignal(controller.signal).limit(HISTORY_PAGE_SIZE)
    const { data, error, status } = await Promise.race([query, new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new InstanceHistoryError('timeout', 408))
        controller.abort()
      }, HISTORY_READ_TIMEOUT_MS)
    })])
    if (status === 401 || status === 403 || error?.code === '42501') throw new InstanceHistoryError('denied', 403)
    if (error || !Array.isArray(data)) throw new InstanceHistoryError('unavailable', status || 503)
    const seen = new Set<string>()
    return (data as InstanceLog[]).slice().reverse().filter(log => {
      if (seen.has(log.id)) return false
      seen.add(log.id)
      return true
    })
  } finally {
    clearTimeout(timer)
  }
}