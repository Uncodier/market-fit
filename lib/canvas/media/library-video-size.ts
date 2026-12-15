import 'server-only'
import { isSameOriginRequest } from '@/lib/http/is-same-origin-request'
import { queryParams } from '../api/input'
import { canvasJson, fail, requireUuid, withCanvasAccess } from '../api/server'
import { isWorkspaceVideoDigest } from '../source-formats'
import { videoDisplaySize } from './video-display-size'
import { downloadWorkspaceVideo, readWorkspaceVideos, sameWorkspaceVideo } from './workspace-videos'

/** A targeted geometry hint for insertion from the private catalog; never an
 * original-byte endpoint, playback pin, public poster read, or analysis job. */
export function readLibraryVideoSize(request: Request, context: { params: Promise<{ assetId: string }> }) {
  return withCanvasAccess(request, async access => {
    const headers = request.headers, site = headers.get('sec-fetch-site')
    if (!headers.has('x-canvas-expected-site') || !headers.has('x-canvas-expected-actor') ||
        (site !== null && site !== 'same-origin') || (headers.has('origin') && !isSameOriginRequest(request))) fail('forbidden')
    const id = requireUuid((await context.params).assetId), digest = queryParams(request, ['digest']).get('digest')
    if (!isWorkspaceVideoDigest(digest)) fail('invalid_input')
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)])
    const current = async () => (await readWorkspaceVideos(access, [id], signal)).get(id)
    const source = await current()
    if (!source || source.digest !== digest) fail('not_found')
    const bytes = await downloadWorkspaceVideo(access, source, signal, 'not_found')
    const videoSize = videoDisplaySize(bytes, source.mime)
    if (!sameWorkspaceVideo(source, await current())) fail('not_found')
    signal.throwIfAborted()
    return canvasJson({ videoSize })
  })
}