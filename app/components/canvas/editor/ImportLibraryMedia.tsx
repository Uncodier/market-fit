import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import type { CanvasBinAsset } from '@/lib/canvas/source-formats'
import { binAsset, catalogRoot } from './asset-catalog'

type MediaKind = 'image' | 'video'

function importError(status: number, kind: MediaKind) {
  switch (status) {
    case 401: case 403: return 'Access changed. Reopen the library to check your permissions.'
    case 413: return kind === 'image' ? 'This image is too large. Choose a PNG, JPEG, or WebP of at most 8 MiB.' : 'This video is too large. Choose an MP4 or WebM file of at most 16 MiB.'
    case 404: case 415: case 422: return kind === 'image' ? 'This original is unavailable or is not a readable, static PNG, JPEG, or WebP of up to 16 megapixels.' : 'This original is unavailable or is not a supported MP4 or WebM video.'
    default: return 'Could not confirm the private copy. Retry to use the same copy request.'
  }
}

/** Mounted only for the current selection. A late import must not edit a different draft or selection. */
export function ImportLibraryMedia({ sourceId, kind, actor, site, operationKey, onImported }: {
  sourceId: string; kind: MediaKind; actor: string; site: string; operationKey: () => string; onImported: (copy: CanvasBinAsset) => void
}) {
  const active = useRef<AbortController | null>(null), completed = useRef(onImported)
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  useLayoutEffect(() => { completed.current = onImported }, [onImported])
  useLayoutEffect(() => () => { active.current?.abort(); active.current = null }, [])

  async function importOriginal() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true); setMessage('')
    const timeout = setTimeout(() => controller.abort(), 120_000)
    try {
      const key = operationKey()
      const response = await fetch(`${catalogRoot}/${sourceId}/import`, {
        method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store',
        headers: { 'Idempotency-Key': key, 'X-Canvas-Expected-Actor': actor, 'X-Canvas-Expected-Site': site }, signal: controller.signal,
      })
      if (active.current !== controller || controller.signal.aborted) return
      if (response.status !== 201) { setMessage(importError(response.status, kind)); return }
      const asset = binAsset.parse(await response.json())
      if (asset.id !== key || asset.id === sourceId || asset.kind !== kind ||
        !(kind === 'image' ? asset.workspaceImageDigest : asset.workspaceVideoDigest)) throw new Error('Unconfirmed private copy')
      if (active.current === controller && !controller.signal.aborted) completed.current(asset)
    } catch {
      if (active.current === controller) setMessage(importError(503, kind))
    } finally {
      clearTimeout(timeout)
      if (active.current === controller) { active.current = null; setBusy(false) }
    }
  }
  return <div className="space-y-2 rounded border p-2 text-xs">
    <p>Canvas will insert a private copy at the playhead. The original {kind} stays in your library.</p>
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void importOriginal()}>{busy ? `Importing ${kind}…` : 'Import and insert'}</Button>
    {message && <p role="alert" className="text-destructive">{message}</p>}
  </div>
}