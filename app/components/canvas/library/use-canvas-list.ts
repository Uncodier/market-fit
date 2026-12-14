"use client"

import { useEffect, useMemo, useReducer, useState } from 'react'
import type { CanvasList } from '@/lib/canvas/contracts'
import { useCanvasTransport } from '@/lib/canvas/transport/use-canvas-transport'

export function useCanvasList(query: string, status: 'active' | 'archived', collectionRevision?: string) {
  const api = useCanvasTransport()
  const [page, setPage] = useState<{ query: string; status: string; cursor: string | null } | null>(null)
  const cursor = page?.query === query && page.status === status ? page.cursor : null
  const [revision, refresh] = useReducer((v: number) => v + 1, 0)
  const target = useMemo(() => ({ api, cursor, query, status, revision, collectionRevision }), [api, cursor, query, status, revision, collectionRevision])
  const [read, setRead] = useState<{ target: typeof target; value?: CanvasList; error?: string } | null>(null)

  useEffect(() => {
    if (!target.api) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void target.api?.listCanvases({ query: target.query, status: target.status, cursor: target.cursor ?? undefined, limit: 24 }, controller.signal)
        .then(value => { if (!controller.signal.aborted) setRead({ target, value }) }, () => {
          if (!controller.signal.aborted) setRead({ target, error: 'Could not load this Canvas collection.' })
        })
    }, target.query ? 200 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [target])

  const result = read?.target === target ? read : null
  return { items: result?.value?.items ?? [], loading: !!api && !result, error: !api ? 'Workspace access is unavailable.' : result?.error,
    canCreate: result?.value?.permissions.create === true, canEdit: result?.value?.permissions.edit === true,
    canArchive: result?.value?.permissions.delete === true, next: result?.value?.next_cursor ?? null, cursor, refresh,
    goTo: (next: string | null) => setPage({ cursor: next, status, query }) }
}
