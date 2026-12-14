import 'server-only'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { z } from 'zod'
import { isSameOriginRequest } from '@/lib/http/is-same-origin-request'
import { readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { queryParams } from '../api/input'
import { fail, protectedHeaders, requireUuid, withCanvasAccess, type CanvasAccess } from '../api/server'
import { identifyCanvasUpload } from '../source-formats'
import { thumbnailFormats, thumbnailMaxInput } from './thumbnail-formats'
import type { CanvasMediaRpcArgs } from './rpc-types'

const proof = z.object({ digest: z.string().regex(/^[a-f0-9]{64}$/), bytes: z.number().int().positive().max(thumbnailMaxInput),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']), object_id: z.string().uuid(),
  object_version: z.string().max(200).regex(/\S/),
}).strict()
const edge = 320, maxPixels = 16_777_216, maxOutput = 256 * 1024

async function currentSource(access: CanvasAccess, id: string, signal: AbortSignal) {
  const args = { p_site_id: access.siteId, p_asset_id: id } satisfies CanvasMediaRpcArgs['canvas_library_thumbnail_source']
  const { data, error } = await access.db.rpc('canvas_library_thumbnail_source', args).abortSignal(signal)
  if (error) fail(error.code === '42501' ? 'forbidden' : 'unavailable')
  if (data === null) fail('not_found')
  return proof.parse(data)
}

async function renderStill(bytes: Uint8Array, mime: keyof typeof thumbnailFormats) {
  // Do not pass SVG, PDF or arbitrary bytes to a multi-format decoder. Only a
  // recognized raster from this exact verified generation can reach libvips.
  const signature = identifyCanvasUpload(bytes, mime)
  if (signature.mime !== mime || signature.ext !== thumbnailFormats[mime]) fail('not_found')
  try {
    const still = sharp(bytes, { limitInputPixels: maxPixels, failOn: 'warning', page: 0, pages: 1, ignoreIcc: true })
      .timeout({ seconds: 3 })
    const meta = await still.metadata()
    if (meta.format !== mime.slice('image/'.length) || !(meta.width > 0 && meta.height > 0) ||
        Math.max(meta.width, meta.height) > 16384 || meta.width * meta.height > maxPixels) return fail('not_found')
    // Sharp strips the source metadata by default. No original or multi-frame output.
    const { data, info } = await still.autoOrient().resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 72, effort: 2 }).toBuffer({ resolveWithObject: true })
    if (info.format !== 'webp' || info.width > edge || info.height > edge || !data.length || data.length > maxOutput) fail('not_found')
    return data
  } catch { return fail('not_found') }
}

export function readLibraryThumbnail(request: Request, context: { params: Promise<{ assetId: string }> }) {
  return withCanvasAccess(request, async access => {
    queryParams(request, [])
    // Browser GET may omit Origin. Require the tab's deny-only preconditions;
    // a bare image tag or a cross-origin request must not select private pixels.
    const headers = request.headers, fetchSite = headers.get('sec-fetch-site')
    if (!headers.has('x-canvas-expected-site') || !headers.has('x-canvas-expected-actor') ||
        (fetchSite !== null && fetchSite !== 'same-origin') || (headers.has('origin') && !isSameOriginRequest(request))) fail('forbidden')
    const id = requireUuid((await context.params).assetId)
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12_000)])
    const source = await currentSource(access, id, signal)
    const key = `${access.siteId}/${id}/${source.digest}.${thumbnailFormats[source.mime]}`
    // Storage forwards these GET options to fetch; keep redirects disabled for private bytes.
    const downloadOptions = { cache: 'no-store', redirect: 'error', signal } satisfies RequestInit
    const download = await access.db.storage.from('canvas-sources')
      .download(key, {}, downloadOptions).asStream()
    if (download.error || !download.data) fail('not_found')
    let bytes: Uint8Array
    try { bytes = await readLimitedRequestBody(new Response(download.data), source.bytes) }
    catch (error) { return fail(error instanceof RequestBodyTooLargeError ? 'not_found' : 'unavailable') }
    if (bytes.length !== source.bytes || createHash('sha256').update(bytes).digest('hex') !== source.digest) fail('not_found')
    signal.throwIfAborted()
    const thumbnail = await renderStill(bytes, source.mime)
    const latest = await currentSource(access, id, signal)
    if (source.object_id !== latest.object_id || source.object_version !== latest.object_version || source.digest !== latest.digest ||
        source.bytes !== latest.bytes || source.mime !== latest.mime) fail('not_found')
    signal.throwIfAborted()
    return new Response(new Uint8Array(thumbnail).buffer, { headers: { ...protectedHeaders,
      'Content-Type': 'image/webp', 'Content-Length': String(thumbnail.length), 'Content-Disposition': 'inline',
      'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
    } })
  })
}