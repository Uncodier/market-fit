import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import type { CanvasBinAsset } from '@/lib/canvas/source-formats'
import { binAsset, catalogRoot } from './asset-catalog'

function importError(status: number) {
  switch (status) {
    case 401: case 403: return 'Access changed. Reopen the library to check your permissions.'
    case 413: return 'This video is too large. Choose an MP4 or WebM file of at most 16 MiB.'
    case 404: case 415: case 422: return 'This original is unavailable or is not a supported MP4 or WebM video.'
    default: return 'Could not confirm the private copy. Retry to use the same copy request.'
  }
}

/** Mounted only for the current selection. A late import must not edit a different draft or selection. */
export function ImportLibraryVideo({ sourceId, actor, site, operationKey, onImported }: {
  sourceId: string; actor: string; site: string; operationKey: () => string; onImported: (video: CanvasBinAsset) => void
}) {
  const active = useRef<AbortController | null>(null), completed = useRef(onImported)
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  useLayoutEffect(() => { completed.current = onImported }, [onImported])
  useLayoutEffect(() => () => { active.current?.abort(); active.current = null }, [])

  async function importVideo() {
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
      if (active.current !== controller) return
      if (response.status !== 201) { setMessage(importError(response.status)); return }
      const asset = binAsset.parse(await response.json())
      if (asset.id !== key || asset.id === sourceId || asset.kind !== 'video' || !['video/mp4', 'video/webm'].includes(asset.mime)) {
        throw new Error('Unconfirmed video')
      }
      if (active.current === controller) completed.current(asset)
    } catch {
      if (active.current === controller) setMessage(importError(503))
    } finally {
      clearTimeout(timeout)
      if (active.current === controller) { active.current = null; setBusy(false) }
    }
  }
  return <div className="space-y-2 rounded border p-2 text-xs">
    <p>Canvas will create a private copy for playback and insert it at the playhead. The original video stays in your library.</p>
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void importVideo()}>{busy ? 'Importing video…' : 'Import and insert'}</Button>
    {message && <p role="alert" className="text-destructive">{message}</p>}
  </div>
}