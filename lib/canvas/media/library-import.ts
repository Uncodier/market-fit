import 'server-only'
import { validateAssetUrl } from '@/app/api/assets/proxy-security'
import { publicLibraryVideoUrl, maxLibraryVideoBytes } from '@/lib/canvas/media/public-library-video'
import { readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { queryParams } from '../api/input'
import { fail, requireUuid, withCanvasAccess, type CanvasAccess } from '../api/server'
import { verifyCanvasSource } from './verify-source'
import type { CanvasMediaRpcArgs } from './rpc-types'

async function requireImportPermission({ db, siteId }: CanvasAccess, signal: AbortSignal) {
  // The invoker catalog checks source select access as well as the insert capability.
  const args = { p_site_id: siteId, p_limit: 1 } satisfies CanvasMediaRpcArgs['canvas_asset_catalog']
  const { data, error } = await db.rpc('canvas_asset_catalog', args).abortSignal(signal)
  if (error) fail(error.code === '42501' ? 'forbidden' : 'unavailable')
  if (data?.error?.code === 'forbidden' || data?.can_upload === false) fail('forbidden')
  if (data?.error || data?.can_upload !== true) fail('unavailable')
}

async function publicSource({ db, siteId }: CanvasAccess, sourceId: string, signal: AbortSignal) {
  const { data: row, error } = await db.from('assets').select('id,site_id,is_public,name,file_path,file_type,file_size')
    .eq('site_id', siteId).eq('is_public', true).eq('id', sourceId).abortSignal(signal).maybeSingle()
  if (error) fail(error.code === '42501' ? 'forbidden' : 'unavailable')
  if (!row || row.id !== sourceId || row.site_id !== siteId || row.is_public !== true) fail('not_found')
  const url = publicLibraryVideoUrl(row.file_path, row.file_type, row.file_size)
  if (!url) fail('asset_unavailable')
  const name = typeof row.name === 'string' ? row.name.trim() : ''
  if (!name || name.length > 200 || /[\x00-\x1f\x7f]/.test(name)) fail('asset_unavailable')
  return { url, name, size: row.file_size as number | null }
}

async function fetchVideo(url: string, knownSize: number | null, signal: AbortSignal) {
  // The narrow public-object check comes first. Apply the project's public DNS/IP check too;
  // don't use its general-purpose redirect-following asset proxy or the authenticated Storage client.
  const target = await validateAssetUrl(url)
  signal.throwIfAborted()
  const ext = /\.webm$/i.test(target.pathname) ? 'webm' : 'mp4'
  const mime = ext === 'webm' ? 'video/webm' : 'video/mp4'
  const response = await fetch(target.href, { method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
    referrerPolicy: 'no-referrer', signal })
  if (response.status !== 200 || response.redirected || response.headers.has('content-range') ||
      response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== mime) {
    await response.body?.cancel(); fail('asset_unavailable')
  }
  const length = response.headers.get('content-length')
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxLibraryVideoBytes ||
      (knownSize !== null && Number(length) !== knownSize))) {
    await response.body?.cancel(); fail(Number(length) > maxLibraryVideoBytes ? 'payload_too_large' : 'asset_unavailable')
  }
  let bytes: Uint8Array
  try { bytes = await readLimitedRequestBody(response, knownSize ?? maxLibraryVideoBytes) }
  catch (error) { return fail(error instanceof RequestBodyTooLargeError ? 'payload_too_large' : 'unavailable') }
  signal.throwIfAborted()
  if ((length !== null && bytes.length !== Number(length)) || (knownSize !== null && bytes.length !== knownSize)) fail('asset_unavailable')
  return { bytes, mime, ext }
}

export function importLibraryVideo(request: Request, context: { params: Promise<{ assetId: string }> }) {
  return withCanvasAccess(request, async access => {
    queryParams(request, [])
    if (!request.headers.has('x-canvas-expected-actor') || !request.headers.has('x-canvas-expected-site')) fail('forbidden')
    const sourceId = requireUuid((await context.params).assetId), assetId = requireUuid(request.headers.get('idempotency-key'))
    if (assetId === sourceId) fail('invalid_input')
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)])
    await requireImportPermission(access, signal)
    // Next's Node adapter can supply a stream even for a zero-length POST.
    // Never parse a URL, filename, type, or other input out of it.
    try { await readLimitedRequestBody(request, 0) } catch { return fail('invalid_input') }
    signal.throwIfAborted()
    const source = await publicSource(access, sourceId, signal)
    const { bytes, mime, ext } = await fetchVideo(source.url, source.size, signal)
    return verifyCanvasSource(access, assetId, source.name, bytes, { mime, ext }, request.signal)
  })
}