import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { canvasJson, fail, type CanvasAccess } from '../api/server'
import { assetKind, maxCanvasVideoBytes } from '../source-formats'
import { sourceAttester } from './attestation'
import { matchesLibraryVideo } from './library-video-signature'
import { downloadWorkspaceVideo, isWorkspaceVideoMime, readWorkspaceVideos, sameWorkspaceVideo } from './workspace-videos'
import type { CanvasMediaRpcArgs } from './rpc-types'

const generationProof = z.object({ id: z.string().uuid(), version: z.string().max(200).regex(/\S/) }).strict()

/** Both intakes supply server-classified bytes; neither a catalog row nor a successful upload is proof. */
export async function verifyCanvasSource(access: CanvasAccess, assetId: string, name: string,
  bytes: Uint8Array, { mime, ext }: { mime: string; ext: string }, signal: AbortSignal) {
  const { db, siteId, userId } = access
  if (isWorkspaceVideoMime(mime)) {
    if (bytes.length > maxCanvasVideoBytes) fail('payload_too_large')
    if (!matchesLibraryVideo(bytes, mime)) fail('asset_unavailable')
  }
  const digest = createHash('sha256').update(bytes).digest('hex')
  const source = { p_site_id: siteId, p_asset_id: assetId }
  const { data, error } = await db.rpc('canvas_admit_source', {
    ...source, p_name: name, p_digest: digest, p_ext: ext, p_mime: mime, p_size: bytes.length,
  } satisfies CanvasMediaRpcArgs['canvas_admit_source'])
  if (error) fail(error.code === '42501' ? 'forbidden' : 'unavailable')
  if (data?.error?.code === 'forbidden') fail('forbidden')
  if (data?.id !== assetId || data?.name !== name || data?.mime !== mime) fail('asset_unavailable')

  const key = `${siteId}/${assetId}/${digest}.${ext}`
  const bucket = db.storage.from('canvas-sources')
  const uploaded = await bucket.upload(key, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    { contentType: mime, cacheControl: '0', upsert: false })
  if (uploaded.error && ([401, 403].includes(uploaded.error.status ?? 0) ||
      ['401', '403'].includes(uploaded.error.statusCode ?? ''))) fail('forbidden')
  // Video copies are for ordinary editor playback, not revision pins or media analysis.
  // A lost upload response or duplicate key may be reconciled only by checking the exact object.
  if (isWorkspaceVideoMime(mime)) {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    const current = async () => (await readWorkspaceVideos(access, [assetId], deadline)).get(assetId)
    const before = await current()
    if (!before || before.digest !== digest || before.bytes !== bytes.length || before.mime !== mime) fail('unavailable')
    await downloadWorkspaceVideo(access, before, deadline, 'unavailable')
    if (!sameWorkspaceVideo(before, await current())) fail('unavailable')
    deadline.throwIfAborted()
    return canvasJson({ id: assetId, name, mime, kind: 'video', workspaceVideoDigest: digest }, 201)
  }
  const generation = await db.rpc('canvas_source_generation', source)
  if (generation.error !== null) fail(generation.error?.code === '42501' ? 'forbidden' : 'unavailable')
  const proof = generationProof.safeParse(generation.data)
  if (!proof.success) fail('unavailable')

  // Reconcile an ambiguous upload only against this immutable user-scoped key and exact length.
  const readOptions = { cache: 'no-store', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) } satisfies RequestInit
  const existing = await bucket.download(key, {}, readOptions).asStream()
  if (existing.error || !existing.data) fail('unavailable')
  const reader = existing.data.getReader(), hash = createHash('sha256')
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > bytes.length) { await reader.cancel(); fail('unavailable') }
      hash.update(value)
    }
  } finally { reader.releaseLock() }
  if (size !== bytes.length || hash.digest('hex') !== digest) fail('unavailable')

  const slot = { ...source, p_object: proof.data.id, p_generation: proof.data.version } satisfies CanvasMediaRpcArgs['canvas_verify_source']
  const attested = await sourceAttester().rpc('canvas_attest_source', {
    ...slot, p_actor: userId, p_digest: digest, p_mime: mime, p_size: bytes.length,
  })
  if (attested.error !== null || attested.data !== true) fail('unavailable')

  // Only the original user can publish the attested generation under current RLS.
  const verified = await db.rpc('canvas_verify_source', slot)
  if (verified.error !== null) fail(verified.error?.code === '42501' ? 'forbidden' : 'unavailable')
  if (verified.data !== true) fail('unavailable')
  return canvasJson({ id: assetId, name, mime, kind: assetKind(mime) }, 201)
}