import { canvasJson, withCanvasAccess, fail, requireUuid } from '@/lib/canvas/api/server'
import { queryParams } from '@/lib/canvas/api/input'
import { identifyCanvasUpload, isWorkspaceImageMime, maxCanvasImageBytes, maxCanvasVideoBytes } from '@/lib/canvas/source-formats'
import { readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { verifyCanvasSource } from '@/lib/canvas/media/verify-source'
import { sourceAttesterConfigured } from '@/lib/canvas/media/attestation'
import { isWorkspaceVideoMime } from '@/lib/canvas/media/workspace-videos'
export { listLibraryAssets as GET } from '@/lib/canvas/media/library-catalog'

const limit = 100 * 1024 * 1024

function workspaceMediaOnlyResponse() {
  return canvasJson({ error: { code: 'unavailable', message: 'Choose a static PNG, JPEG, or WebP image (up to 8 MiB) or an MP4 or WebM video (up to 16 MiB).' } }, 503)
}

export function POST(request: Request) {
  return withCanvasAccess(request, async access => {
    queryParams(request, [])
    const assetId = requireUuid(request.headers.get('idempotency-key'))
    let name: string
    try { name = decodeURIComponent(request.headers.get('x-canvas-filename') ?? '').trim() } catch { return fail('invalid_input') }
    if (!name || name.length > 200 || /[\x00-\x1f\x7f]/.test(name)) fail('invalid_input')
    // Check capability before buffering even one media body. Never fetch a URL provided by the uploader.
    const check = await access.db.rpc('canvas_source_library', { p_site_id: access.siteId, p_query: '', p_limit: 1 })
    if (check.error) fail(check.error.code === '42501' ? 'forbidden' : 'unavailable')
    if (check.data?.can_upload !== true) fail('forbidden')
    const hint = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? ''
    const videoHint = isWorkspaceVideoMime(hint) || hint === 'video/x-m4v'
    const unspecified = hint === '' || hint === 'application/octet-stream'
    const videoFile = videoHint || (unspecified && /\.(mp4|m4v|webm)$/i.test(name))
    const imageFile = isWorkspaceImageMime(hint) || (unspecified && /\.(png|jpe?g|webp)$/i.test(name))
    if (request.headers.has('x-canvas-image-mode') && request.headers.get('x-canvas-image-mode') !== 'workspace') fail('invalid_input')
    const workspaceImage = request.headers.get('x-canvas-image-mode') === 'workspace'
    const restricted = !videoFile && !sourceAttesterConfigured()
    if (restricted && !imageFile && !unspecified) return workspaceMediaOnlyResponse()
    const maxBytes = imageFile && (workspaceImage || restricted) ? maxCanvasImageBytes : videoFile || restricted ? maxCanvasVideoBytes : limit
    let bytes: Uint8Array
    try { bytes = await readLimitedRequestBody(request, maxBytes) }
    catch (error) { return fail(error instanceof RequestBodyTooLargeError ? 'payload_too_large' : 'invalid_input') }
    if (!bytes.length) fail('invalid_input')
    const format = identifyCanvasUpload(bytes, hint)
    if (videoFile && !isWorkspaceVideoMime(format.mime)) fail('asset_unavailable')
    if (imageFile && (!isWorkspaceImageMime(format.mime) || (!unspecified && format.mime !== hint))) fail('asset_unavailable')
    if (restricted && !isWorkspaceVideoMime(format.mime) && !isWorkspaceImageMime(format.mime)) return workspaceMediaOnlyResponse()
    if (isWorkspaceVideoMime(format.mime) || isWorkspaceImageMime(format.mime)) {
      const length = request.headers.get('content-length')
      if (length !== null && (!/^\d+$/.test(length) || Number(length) !== bytes.length)) fail('invalid_input')
    }
    // Legacy callers with an attester can still request a revision-pinnable upload.
    return verifyCanvasSource(access, assetId, name, bytes, format, request.signal, { ordinaryImage: workspaceImage || restricted })
  })
}