"use client"

import { useEffect, useState } from "react"
import { z } from "zod"

const status = z.object({ expiresAt: z.string().datetime({ offset: true }).nullable() }).strict()

export function usePendingOwnershipInvitation(siteId: string, busy: boolean) {
  const [expiresAt, setExpiresAt] = useState<number | null>(null)

  useEffect(() => {
    // Pause reads while a mutation is in flight and recheck when it settles,
    // including delivery errors (the invitation may already be stored).
    if (busy) return
    let controller: AbortController | undefined
    async function refresh() {
      controller?.abort()
      const { signal } = (controller = new AbortController())
      try {
        const response = await fetch(`/api/sites/transfer-ownership/status?${new URLSearchParams({ siteId })}`, {
          credentials: "same-origin", cache: "no-store", redirect: "error", signal,
        })
        const result = status.safeParse(response.ok ? await response.json() : null)
        if (!signal.aborted) {
          const value = result.success && result.data.expiresAt ? Date.parse(result.data.expiresAt) : 0
          setExpiresAt(value > Date.now() ? value : null)
        }
      } catch {
        if (!signal.aborted) setExpiresAt(null)
      }
    }

    void refresh()
    window.addEventListener("focus", refresh)
    return () => {
      controller?.abort()
      window.removeEventListener("focus", refresh)
    }
  }, [siteId, busy])

  useEffect(() => {
    if (expiresAt === null) return
    const timer = window.setTimeout(() => setExpiresAt(null), Math.max(0, expiresAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [expiresAt])

  return { hasPendingInvitation: expiresAt !== null, clearPendingInvitation: () => setExpiresAt(null) }
}