import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { retryTransient } from '@/lib/http/transient-retry'
import { fail, type CanvasAccess } from '../api/server'
import { maxCanvasImageBytes, workspaceImageMimes } from '../source-formats'
import type { CanvasMediaRpcArgs } from './rpc-types'
import { staticRasterSize } from './static-raster'
import { thumbnailFormats } from './thumbnail-formats'

const image = z.object({
  id: z.string().uuid(), digest: z.string().length(64).regex(/^[a-f0-9]+$/),
  mime: z.enum(workspaceImageMimes), bytes: z.number().int().positive().max(maxCanvasImageBytes),
  object_id: z.string().uuid(), object_version: z.string().max(200).regex(/\S/),
}).strict()
export type WorkspaceImage = z.infer<typeof image>
type Actor = Pick<CanvasAccess, 'db' | 'siteId'>
type Mismatch = 'not_found' | 'unavailable'
class WorkspaceImageLookupTimeout extends Error {}

/** Metadata is neither proof of readable pixels nor a revision pin. */
export async function readWorkspaceImages({ db, siteId }: Actor, assetIds: string[], signal: AbortSignal) {
  const found = new Map<string, WorkspaceImage>()
  if (!assetIds.length) return found
  const wanted = new Set(assetIds)
  if (assetIds.length > 24 || wanted.size !== assetIds.length) fail('unavailable')
  const args = { p_site_id: siteId, p_asset_ids: assetIds } satisfies CanvasMediaRpcArgs['canvas_workspace_images']
  const { data, error } = await db.rpc('canvas_workspace_images', args).abortSignal(signal)
  if (error?.code === '57014') throw new WorkspaceImageLookupTimeout()
  if (error !== null) fail(error?.code === '42501' ? 'forbidden' : 'unavailable')
  if (data?.error?.code === 'forbidden') fail('forbidden')
  for (const row of z.array(image).max(wanted.size).parse(data)) {
    if (!wanted.has(row.id) || found.has(row.id)) fail('unavailable')
    found.set(row.id, row)
  }
  return found
}

export function sameWorkspaceImage(before: WorkspaceImage, after?: WorkspaceImage) {
  return !!after && before.id === after.id && before.object_id === after.object_id && before.object_version === after.object_version &&
    before.bytes === after.bytes && before.digest === after.digest && before.mime === after.mime
}

async function readHashedBytes({ db, siteId }: Actor, source: WorkspaceImage, signal: AbortSignal, mismatch: Mismatch) {
  signal.throwIfAborted()
  const key = `${siteId}/${source.id}/${source.digest}.${thumbnailFormats[source.mime]}`
  const options = { cache: 'no-store', redirect: 'error', signal } satisfies RequestInit
  const { data, error } = await db.storage.from('canvas-sources').download(key, {}, options).asStream()
  if (error || !data) fail(mismatch)
  const reader = data.getReader(), bytes = new Uint8Array(source.bytes)
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value.byteLength > bytes.length - size) { await reader.cancel(); fail(mismatch) }
      bytes.set(value, size); size += value.byteLength
    }
  } finally { reader.releaseLock() }
  signal.throwIfAborted()
  if (size !== bytes.length || createHash('sha256').update(bytes).digest('hex') !== source.digest) fail(mismatch)
  return bytes
}

/** Caller must recheck the generation and relevant access after the decode, before release. */
export async function downloadWorkspaceImage(access: Actor, source: WorkspaceImage, signal: AbortSignal, mismatch: Mismatch) {
  const checked = image.safeParse(source)
  if (!checked.success) fail(mismatch)
  const bytes = await readHashedBytes(access, checked.data, signal, mismatch)
  if (!await staticRasterSize(bytes, checked.data.mime, signal)) fail(mismatch)
  return bytes
}

/** The admitted digest comes from a full pre-upload decode. Identical readback
 * bytes don't need decoding twice. A direct Storage write doesn't get this shortcut on playback. */
export async function confirmWorkspaceImage(access: Actor, expected: Pick<WorkspaceImage, 'id' | 'digest' | 'bytes' | 'mime'>, signal: AbortSignal) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
  const current = async () => (await retryTransient(() => readWorkspaceImages(access, [expected.id], deadline), {
    signal: deadline, maxRetries: 1, shouldRetry: error => error instanceof WorkspaceImageLookupTimeout,
  })).get(expected.id)
  const before = await current()
  if (!before || before.digest !== expected.digest || before.bytes !== expected.bytes || before.mime !== expected.mime) fail('unavailable')
  await readHashedBytes(access, before, deadline, 'unavailable')
  if (!sameWorkspaceImage(before, await current())) fail('unavailable')
  deadline.throwIfAborted()
}