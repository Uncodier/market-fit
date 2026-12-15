import { useLayoutEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { readDemoLocalAsset } from '@/app/canvas/demo/recorded-media'
import { isWorkspaceVideoDigest, type CanvasBinAsset } from '@/lib/canvas/source-formats'
import { videoDisplaySize } from '@/lib/canvas/media/video-display-size'
import type { CanvasVideoSize } from '@/lib/canvas/video-size'
import { catalogRoot, videoSizeSchema } from './asset-catalog'
import type { CanvasDraftSession } from './draft-session'

type Target = { demoSite: string } | { actor: string; site: string }
const result = z.object({ videoSize: videoSizeSchema.nullable() }).strict()

async function readSize(asset: CanvasBinAsset, target: Target, signal: AbortSignal) {
  if ('demoSite' in target) {
    const stored = await readDemoLocalAsset(target.demoSite, asset.id)
    if (!stored || stored.kind !== 'video') throw new Error('Local video unavailable.')
    return videoDisplaySize(new Uint8Array(stored.bytes), stored.mime)
  }
  const { id, workspaceVideoDigest: digest } = asset
  if (!z.string().uuid().safeParse(id).success || !isWorkspaceVideoDigest(digest)) throw new Error('Workspace video unavailable.')
  const response = await fetch(`${catalogRoot}/${id}/video-size?digest=${digest}`, { credentials: 'same-origin', mode: 'same-origin',
    redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    headers: { 'X-Canvas-Expected-Site': target.site, 'X-Canvas-Expected-Actor': target.actor } })
  if (!response.ok) throw new Error('Workspace video unavailable.')
  return result.parse(await response.json()).videoSize
}

/** No media read on browse/selection. Only an explicit insert/drop with no
 * intake receipt needs this read, and a late lookup cannot edit another draft. */
export function useVideoInsertion(session: CanvasDraftSession, enabled: boolean, report: (message: string) => void) {
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  useLayoutEffect(() => () => { active.current?.abort(); active.current = null }, [session, enabled])
  function insert(asset: CanvasBinAsset, target: Target, apply: (size: CanvasVideoSize | null) => void) {
    if (active.current || !enabled || !session.editable) return
    if (asset.videoSize !== undefined) { apply(asset.videoSize); return }
    const controller = new AbortController(), generation = session.getState().generation
    active.current = controller; setBusy(true)
    void readSize(asset, target, controller.signal).then(size => {
      if (controller.signal.aborted || !session.editable) return
      const state = session.getState()
      if (state.generation !== generation || state.buffered || state.status === 'conflict') {
        report('The draft changed while reading the video. Insert the clip again when ready.'); return
      }
      apply(size)
    }).catch(() => {
      if (!controller.signal.aborted) report('Could not insert this video. Check access to the clip and try again.')
    }).finally(() => {
      if (active.current === controller) active.current = null
      if (!active.current && session.live) setBusy(false)
    })
  }
  return { insert, busy: busy && enabled }
}