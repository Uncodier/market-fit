import { useEffect, useState } from 'react'
import { isDemoSiteId } from '@/lib/demo-utils'
import { createClient } from '@/lib/supabase/client'
import type { InstanceLog } from '../types'

export const EXECUTION_DETAIL_PAGE_SIZE = 8
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FIELDS = 'id,site_id,instance_id,message,log_type,tool_name,details,tool_args,tool_result,screenshot_base64'
type Detail = Pick<InstanceLog, 'id' | 'site_id' | 'instance_id' | 'message' | 'log_type' | 'tool_name' | 'details' | 'tool_args' | 'tool_result' | 'screenshot_base64'>
type Loaded = Map<InstanceLog, Detail | null>

export function hasReadableDetailId(id: string, siteId: string) {
  return UUID.test(id) || (isDemoSiteId(siteId) && /^[a-z0-9_-]{1,100}$/i.test(id))
}

// Timeline entries are reassembled on every composer render. Row references, unlike
// the entry/array wrappers, change on a Realtime UPDATE (even one with the same ID).
function useStableBatch(rows: InstanceLog[]) {
  const [batch, setBatch] = useState(rows)
  if (rows.length === batch.length && rows.every((row, i) => row === batch[i])) return batch
  setBatch(rows)
  return rows
}

/** Mounted only inside an open, authority-keyed disclosure. Never writes into history. */
export function useExecutionDetails(rows: InstanceLog[], siteId: string, instanceId: string) {
  const [limit, setLimit] = useState(EXECUTION_DETAIL_PAGE_SIZE)
  const [loaded, setLoaded] = useState<Loaded>(() => new Map())
  const [failure, setFailure] = useState<{ batch: InstanceLog[] } | null>(null)
  const [denied, setDenied] = useState(false)
  const [attempt, setAttempt] = useState(0)

  // Retire deleted/replaced details; don't display an older payload during refresh.
  const current = new Set(rows)
  if ([...loaded.keys()].some(row => !current.has(row))) {
    setLoaded(new Map([...loaded].filter(([row]) => current.has(row))))
  }
  const batch = useStableBatch(rows.slice(0, limit).filter(row => !loaded.has(row)).slice(0, EXECUTION_DETAIL_PAGE_SIZE))

  useEffect(() => {
    if (denied || !batch.length) return
    const controller = new AbortController()
    const { signal } = controller
    const timeout = setTimeout(() => {
      controller.abort()
      setFailure({ batch })
    }, 15_000)
    async function read() {
      if (signal.aborted) return // Discarded Strict Mode mount.
      try {
        const ids = batch.map(row => row.id)
        const client = createClient()
        // The invoker view also rejects rows that have become private since the header read.
        const query = client.from('instance_log_execution_details').select(FIELDS)
          .eq('site_id', siteId).eq('instance_id', instanceId).in('id', ids).limit(ids.length).abortSignal(signal)
        const { data, status, error } = await (!client._isDemo && typeof query.retry === 'function' ? query.retry(false) : query)
        if (signal.aborted) return
        if (status === 401 || status === 403 || error?.code === '42501') {
          setDenied(true)
          setLoaded(new Map())
          return
        }
        if (error || !Array.isArray(data)) throw new Error('Unavailable')
        const byId = new Map<string, Detail>()
        for (const row of data as Detail[]) {
          if (row && row.site_id === siteId && row.instance_id === instanceId && ids.includes(row.id)) byId.set(row.id, row)
        }
        // An omitted ID is no longer visible or no longer exists. Never widen the read.
        setLoaded(previous => {
          const next = new Map(previous)
          for (const row of batch) next.set(row, byId.get(row.id) ?? null)
          return next
        })
        setFailure(null)
      } catch {
        if (!signal.aborted) setFailure({ batch })
      } finally {
        clearTimeout(timeout)
      }
    }
    queueMicrotask(() => { void read() })
    return () => { clearTimeout(timeout); controller.abort() }
  }, [siteId, instanceId, batch, attempt, denied])

  const failed = failure?.batch === batch
  return { loaded, denied, failed, loading: !denied && !failed && batch.length > 0,
    hasMore: rows.length > limit, loadMore: () => setLimit(n => n + EXECUTION_DETAIL_PAGE_SIZE),
    retry: () => { setFailure(null); setAttempt(n => n + 1) } }
}