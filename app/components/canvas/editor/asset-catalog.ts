import { z } from 'zod'
import { isWorkspaceImageMime, isWorkspaceMediaDigest } from '@/lib/canvas/source-formats'
import { validVideoSize } from '@/lib/canvas/video-size'
import { readLimitedRequestBody } from '@/lib/http/read-limited-request-body'

export const catalogRoot = '/api/canvases/library-assets'
export const videoSizeSchema = z.object({ width: z.number(), height: z.number() }).strict().refine(validVideoSize)
const assetFields = z.object({ id: z.string().uuid(), name: z.string(), mime: z.string(), kind: z.enum(['image','svg','video','audio','font','file']),
  workspaceVideoDigest: z.string().refine(isWorkspaceMediaDigest).optional(), videoSize: videoSizeSchema.nullable().optional(),
  workspaceImageDigest: z.string().refine(isWorkspaceMediaDigest).optional(), imageSize: videoSizeSchema.optional() })
const validReference = (asset: z.infer<typeof assetFields>) =>
  (asset.workspaceVideoDigest === undefined || asset.kind === 'video' && ['video/mp4','video/webm'].includes(asset.mime)) &&
  (asset.workspaceImageDigest === undefined || asset.kind === 'image' && isWorkspaceImageMime(asset.mime))
export const binAsset = assetFields.refine(validReference)
export const importReceipt = assetFields.extend({ sourceId: z.string().uuid(), operationId: z.string().uuid() }).refine(validReference)
const preview = z.discriminatedUnion('type', [z.object({ type: z.literal('private') }), z.object({ type: z.literal('image'), url: z.string().url() }), z.object({ type: z.literal('video'), url: z.string().url() })])
const catalogAsset = assetFields.extend({ sourceId: z.string().uuid().optional(), insertable: z.boolean(), importable: z.literal(true).optional(), preview: preview.nullable() }).refine(validReference)
export const catalogPage = z.object({ items: z.array(catalogAsset).max(24), next: z.string().uuid().nullable(), can_upload: z.boolean(),
  workspace_media_only: z.boolean().optional(), video_only: z.boolean().optional(), upload_block: z.enum(['uploads_disabled', 'permission_denied']).optional() })
export type CatalogAsset = z.infer<typeof catalogAsset>
export type CatalogPage = z.infer<typeof catalogPage>
export const shelfId = (asset: CatalogAsset) => asset.sourceId ?? asset.id

export async function readPrivatePoster(id: string, actor: string, site: string, signal: AbortSignal) {
  const response = await fetch(`${catalogRoot}/${id}/thumbnail`, { credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    headers: { 'X-Canvas-Expected-Site': site, 'X-Canvas-Expected-Actor': actor }, signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) })
  if (!response.ok || response.headers.get('content-type') !== 'image/webp') {
    await response.body?.cancel(); throw new Error('Thumbnail unavailable.')
  }
  const bytes = await readLimitedRequestBody(response, 1048576)
  if (!bytes.length) throw new Error('Thumbnail unavailable.')
  return new Blob([new Uint8Array(bytes)], { type: 'image/webp' })
}