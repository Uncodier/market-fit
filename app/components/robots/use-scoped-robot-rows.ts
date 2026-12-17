"use client"

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuthContext } from '@/app/components/auth/auth-context'
import { useRobotDashboardScope } from '@/app/context/robot-dashboard-scope'
import { createClient } from '@/lib/supabase/client'

type Rows<Row> = Record<string, Row>
type Cached<Row> = { row?: Row; expires: number }
type Snapshot<Row> = { key: string; rows: Rows<Row>; error: string | null; isLoading: boolean }
type Reader<Row> = (site: string, batch: string[], signal: AbortSignal) => Promise<Row[]>
const EMPTY = {}
const BATCH_SIZE = 50
const REFRESH_AFTER_MS = 60_000
const REQUEST_BUDGET_MS = 12_000
const READ_ERROR = 'Could not load instance summaries.'

/** No shared cache or per-instance fallback: one bounded, user-scoped batch at a time. */
export function useScopedRobotRows<Row extends { instance_id: string }>(siteId: string | undefined, ids: string[],
  fields: string, readBatch: Reader<Row>, version: number | string) {
  const { user, isLoading: checkingSession } = useAuthContext()
  const actorId = user?.id
  const scope = useRobotDashboardScope()
  const idKey = JSON.stringify([...new Set(ids)].sort())
  const enabled = !!(fields && siteId && actorId && !checkingSession && scope?.siteId === siteId && scope.actorId === actorId && ids.length)
  const [revision, setRevision] = useState(0)
  const retry = useCallback(() => setRevision(value => value + 1), [])
  // A same-account profile/security update is a new read boundary. Ordinary
  // same-user sign-in confirmations and token rotations do not reset fresh rows.
  useEffect(() => {
    if (!enabled) return
    const subscription = createClient().auth?.onAuthStateChange?.((event: string) => {
      if (event === 'USER_UPDATED') retry()
    })
    return () => subscription?.data.subscription.unsubscribe()
  }, [enabled, retry])
  const identity = enabled ? JSON.stringify([actorId, siteId, scope?.revision, fields, version, revision]) : ''
  const key = enabled ? JSON.stringify([identity, idKey]) : ''
  const retained = useRef({ identity: '', entries: new Map<string, Cached<Row>>() })
  const [snapshot, setSnapshot] = useState<Snapshot<Row> | null>(null)

  useEffect(() => {
    if (!key || !siteId) {
      retained.current = { identity: '', entries: new Map() }
      // Closing the view or signing out also evicts its last successful snapshot.
      let current = true
      queueMicrotask(() => { if (current) setSnapshot(null) })
      return () => { current = false }
    }
    const requested: string[] = JSON.parse(idKey)
    const site = siteId
    if (identity !== retained.current.identity) retained.current = { identity, entries: new Map() }
    const { entries } = retained.current
    const wantedIds = new Set(requested)
    for (const id of entries.keys()) if (!wantedIds.has(id)) entries.delete(id)
    const publish = (isLoading: boolean) => {
      const rows: Rows<Row> = {}
      for (const [id, entry] of entries) if (entry.row) rows[id] = entry.row
      setSnapshot({ key, rows, isLoading, error: null })
    }
    let live = true
    let pending = false
    let lastCompletion = 0
    let request: AbortController | undefined
    async function load() {
      if (!live || pending) return
      pending = true
      try {
        const now = Date.now()
        const missing = requested.filter(id => (entries.get(id)?.expires ?? 0) <= now)
        publish(missing.length > 0)
        for (let i = 0; i < missing.length; i += BATCH_SIZE) {
          const batch = missing.slice(i, i + BATCH_SIZE)
          const wanted = new Set(batch)
          request = new AbortController()
          const deadline = window.setTimeout(() => {
            request?.abort()
            if (live) { entries.clear(); setSnapshot({ key, rows: EMPTY, isLoading: false, error: READ_ERROR }) }
          }, REQUEST_BUDGET_MS)
          try {
            const data = await readBatch(site, batch, request.signal)
            if (!live) return
            if (request.signal.aborted) throw new Error(READ_ERROR)
            const expires = Date.now() + REFRESH_AFTER_MS
            for (const row of data) {
              if (!row || !wanted.delete(row.instance_id)) throw new Error(READ_ERROR)
              entries.set(row.instance_id, { row, expires })
            }
            // Omitted IDs are invisible under RLS, not zero-valued instances.
            for (const id of wanted) entries.set(id, { expires })
            publish(i + BATCH_SIZE < missing.length)
          } finally { window.clearTimeout(deadline) }
        }
      } catch {
        if (live) { entries.clear(); setSnapshot({ key, rows: EMPTY, isLoading: false, error: READ_ERROR }) }
      } finally { pending = false; lastCompletion = Date.now() }
    }
    const onFocus = () => {
      if (!document.hidden && navigator.onLine && Date.now() - lastCompletion >= REFRESH_AFTER_MS) void load()
    }
    // A discarded StrictMode mount never issues its first request.
    queueMicrotask(() => { void load() })
    const timer = window.setInterval(onFocus, 5000)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      live = false
      request?.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [identity, key, siteId, idKey, readBatch])

  const current = key && snapshot?.key === key ? snapshot : null
  const rows: Rows<Row> = current?.rows ?? EMPTY
  return { rows, isLoading: current?.isLoading ?? enabled, error: current?.error ?? null, retry }
}