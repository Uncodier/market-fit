import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { fail, type CanvasAccess } from '../api/server'
import { maxCanvasVideoBytes } from '../source-formats'
import { matchesLibraryVideo } from './library-video-signature'
import type { CanvasMediaRpcArgs } from './rpc-types'

const video = z.object({
  id: z.string().uuid(), digest: z.string().length(64).regex(/^[a-f0-9]+$/),
  mime: z.enum(['video/mp4', 'video/webm']), bytes: z.number().int().positive().max(maxCanvasVideoBytes),
  object_id: z.string().uuid(), object_version: z.string().max(200).regex(/\S/),
}).strict()
export type WorkspaceVideo = z.infer<typeof video>
type Actor = Pick<CanvasAccess, 'db' | 'siteId'>

export class WorkspaceVideoLookupTimeout extends Error {}

export function isWorkspaceVideoMime(mime: string): mime is WorkspaceVideo['mime'] {
  return mime === 'video/mp4' || mime === 'video/webm'
}

/** Ordinary actor lookup. A completed object is not a verified source or a pinned revision. */
export async function readWorkspaceVideos({ db, siteId }: Actor, assetIds: string[], signal: AbortSignal) {
  const result = new Map<string, WorkspaceVideo>()
  if (!assetIds.length) return result
  const wanted = new Set(assetIds)
  if (assetIds.length > 24 || wanted.size !== assetIds.length) fail('unavailable')
  const args = { p_site_id: siteId, p_asset_ids: assetIds } satisfies CanvasMediaRpcArgs['canvas_workspace_videos']
  const { data, error } = await db.rpc('canvas_workspace_videos', args).abortSignal(signal)
  if (error?.code === '57014') throw new WorkspaceVideoLookupTimeout()
  if (error !== null) fail(error?.code === '42501' ? 'forbidden' : 'unavailable')
  if (data?.error?.code === 'forbidden') fail('forbidden')
  for (const item of z.array(video).max(wanted.size).parse(data)) {
    if (!wanted.has(item.id) || result.has(item.id)) fail('unavailable')
    result.set(item.id, item)
  }
  return result
}

export function sameWorkspaceVideo(before: WorkspaceVideo, after?: WorkspaceVideo) {
  return !!after && before.id === after.id && before.object_id === after.object_id &&
    before.object_version === after.object_version && before.digest === after.digest &&
    before.bytes === after.bytes && before.mime === after.mime
}

/** Never download via a supplied locator. The caller must recheck current visibility/generation after this read. */
export async function downloadWorkspaceVideo({ db, siteId }: Actor, source: WorkspaceVideo, signal: AbortSignal,
  mismatch: 'not_found' | 'unavailable') {
  const ext = source.mime === 'video/mp4' ? 'mp4' : 'webm'
  const key = `${siteId}/${source.id}/${source.digest}.${ext}`
  const options = { cache: 'no-store', redirect: 'error', signal } satisfies RequestInit
  const { data, error } = await db.storage.from('canvas-sources').download(key, {}, options).asStream()
  if (error || !data) fail(mismatch)
  const bytes = new Uint8Array(source.bytes), reader = data.getReader()
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value.byteLength > bytes.length - size) { await reader.cancel(); fail(mismatch) }
      bytes.set(value, size)
      size += value.byteLength
    }
  } finally { reader.releaseLock() }
  signal.throwIfAborted()
  if (size !== bytes.length || !matchesLibraryVideo(bytes, source.mime) ||
      createHash('sha256').update(bytes).digest('hex') !== source.digest) fail(mismatch)
  return bytes
}