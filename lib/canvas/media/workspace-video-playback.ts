import 'server-only'
import { isSameOriginRequest } from '@/lib/http/is-same-origin-request'
import { queryParams } from '../api/input'
import { canvasRpc, projectSnapshot } from '../api/rpc'
import { fail, protectedHeaders, requireUuid, requireVersion, withCanvasAccess } from '../api/server'
import { digestSchema } from '../contracts'
import { parseCanvasDocument } from '../source-index'
import { workspaceVideoReferences } from '../workspace-video-references'
import { downloadWorkspaceVideo, readWorkspaceVideos, sameWorkspaceVideo } from './workspace-videos'

type Context = { params: Promise<{ canvasId: string; version: string; assetId: string }> }

function hasReference(html: string, assetId: string, digest: string) {
  try {
    return workspaceVideoReferences(parseCanvasDocument(html)).some(ref => ref.id === assetId && ref.digest === digest)
  } catch { return false } // Ambiguous or unparseable source cannot authorize a private read.
}

export function readWorkspaceVideo(request: Request, context: Context) {
  return withCanvasAccess(request, async access => {
    const headers = request.headers, fetchSite = headers.get('sec-fetch-site')
    if (!headers.has('x-canvas-expected-site') || !headers.has('x-canvas-expected-actor') ||
        (fetchSite !== null && fetchSite !== 'same-origin') || (headers.has('origin') && !isSameOriginRequest(request))) fail('forbidden')

    const digest = digestSchema.safeParse(queryParams(request, ['digest']).get('digest'))
    if (!digest.success) fail('invalid_input')
    const params = await context.params
    const canvasId = requireUuid(params.canvasId), version = requireVersion(params.version), assetId = requireUuid(params.assetId)
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)])
    const readRevision = async () => projectSnapshot(await canvasRpc(access, 'canvas_snapshot', {
      p_site_id: access.siteId, p_canvas_id: canvasId, p_version: version,
    }), canvasId, version)
    const currentSource = async () => {
      const sources = await readWorkspaceVideos(access, [assetId], signal)
      const source = sources.get(assetId)
      if (sources.size !== 1 || !source || source.digest !== digest.data) fail('not_found')
      return source
    }

    const revision = await readRevision()
    if (!hasReference(revision.html, assetId, digest.data)) fail('not_found')
    const source = await currentSource()
    const bytes = await downloadWorkspaceVideo(access, source, signal, 'not_found')

    // Check both grants again, not just the workspace source. Identical revision HTML
    // retains the already parsed marker; a newer head is irrelevant to this read.
    const visible = await readRevision()
    if (visible.sha256 !== revision.sha256 || visible.html !== revision.html) fail('not_found')
    if (!sameWorkspaceVideo(source, await currentSource())) fail('not_found')
    signal.throwIfAborted()
    // Stream only after *all* bytes and both permissions have been checked. An
    // unstreamed function response can hit the host's 4.5 MB response ceiling.
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(bytes); controller.close() },
    })
    return new Response(body, { headers: { ...protectedHeaders,
      'Content-Type': source.mime, 'Content-Length': String(bytes.length), 'Content-Disposition': 'inline',
      'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
    } })
  })
}