"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

/** The selector read owns automatic retries. Menu/reconnect are new recovery
 * signals, not an independent timer loop for an already exhausted read. */
export function useSiteListRecovery(scope: string | null, refresh: () => Promise<void>) {
  const latest = useRef(refresh)
  useEffect(() => { latest.current = refresh }, [refresh])
  // A later visit to the same site is a new scope, even when its old request
  // never settled. It must not inherit the old menu's pending indicator.
  const visit = useMemo(() => scope ? { scope } : null, [scope])
  const [pendingScope, setPendingScope] = useState<typeof visit>(null)
  const run = useRef<(() => Promise<void>) | null>(null)

  useEffect(() => {
    if (!visit) return
    let disposed = false
    let pending = false
    const retry = async () => {
      if (disposed || pending || !navigator.onLine) return
      pending = true
      setPendingScope(visit)
      try { await latest.current() }
      catch { /* The provider owns load errors; recovery cannot fail the workspace. */ }
      finally {
        pending = false
        if (!disposed) setPendingScope(null)
      }
    }
    const onOnline = () => { void retry() }
    run.current = retry
    window.addEventListener("online", onOnline)
    return () => {
      disposed = true
      run.current = null
      window.removeEventListener("online", onOnline)
    }
  }, [visit])

  const retry = useCallback(() => { void run.current?.() }, [])
  return { retry, isRefreshing: !!visit && pendingScope === visit }
}