'use client'

import { useEffect, useRef, useState } from 'react'
import { CanvasFrame } from '@/app/components/canvas/CanvasFrame'
import { parseCanvasDocument, type CanvasDocument } from '@/lib/canvas/document'
import { useCanvasTransport } from '@/lib/canvas/transport/use-canvas-transport'

/** The card keys this projection by identity and revision. Never fetch the head
 * as a substitute for a missing result, or mount an editable session to preview it. */
export function CanvasResultPreview({ id, version }: { id: string; version: number }) {
  const api = useCanvasTransport(), host = useRef<HTMLElement>(null)
  const [preview, setPreview] = useState<{ title: string; doc: CanvasDocument } | null>()
  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      try {
        const snapshot = await api.getCanvas(id, version, controller.signal)
        if (!controller.signal.aborted) setPreview(snapshot.archived_at ? null : {
          title: snapshot.title, doc: parseCanvasDocument(snapshot.html),
        })
      } catch { if (!controller.signal.aborted) setPreview(null) }
    }
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries, observer) => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); void load() }
    })
    if (observer && host.current) observer.observe(host.current); else void load()
    return () => { observer?.disconnect(); controller.abort() }
  }, [api, id, version])

  return <figure ref={host} aria-label={`Canvas result, version ${version}`} className="rounded-xl border bg-muted/30 p-2">
    {preview ? <><div className="pointer-events-none relative mx-auto max-h-60 max-w-full overflow-hidden rounded-lg" style={{ aspectRatio: `${preview.doc.width}/${preview.doc.height}` }}>
      {/* Project the saved composition without granting the frame an asset-read scope. */}
      <CanvasFrame className="absolute inset-0" document={preview.doc} mode="preview" timeMs={0} />
    </div><figcaption className="mt-1 text-xs text-muted-foreground"><span className="block truncate">{preview.title} · v{version}</span>
      {preview.doc.layers.some(layer => ['audio','video','image','file'].includes(layer.kind) || layer.attrs['data-asset-id']) &&
        <span>Open the result to load its media.</span>}
    </figcaption></>
      : <p role="status" className="p-3 text-sm">{preview === null ? 'Canvas preview unavailable.' : 'Loading Canvas preview…'}</p>}
  </figure>
}