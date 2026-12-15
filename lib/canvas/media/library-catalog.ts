import 'server-only'
import { z } from 'zod'
import { canvasJson, fail, requireUuid, withCanvasAccess, type CanvasAccess } from '../api/server'
import { queryParams } from '../api/input'
import { safePublicPreviewUrl } from '../public-preview-url'
import { assetKind, isWorkspaceImageMime, maxCanvasImageBytes, maxCanvasVideoBytes } from '../source-formats'
import { catalogAssetKind } from '../asset-label'
import { canReadThumbnail } from './thumbnail-formats'
import { sourceAttesterConfigured } from './attestation'
import { publicLibraryOriginal } from './public-library-original'
import { readWorkspaceImages } from './workspace-images'
import { isWorkspaceVideoMime, readWorkspaceVideos } from './workspace-videos'
import type { CanvasMediaRpcArgs } from './rpc-types'

const pageSize = 24
const row = z.object({
  // Postgres bounds these text fields in code points; astral characters use two UTF-16 units.
  id: z.string().uuid(), name: z.string().max(400), file_type: z.string().max(256), file_size: z.number().nullable(),
  insertable: z.boolean(), public_media: z.boolean(),
  import_copy_id: z.string().uuid().nullish(),
})
const page = z.object({ items: z.array(row).max(pageSize), next: z.string().uuid().nullable(), can_upload: z.boolean() })
type Listed = z.infer<typeof row>
type PublicPreview = { type: 'image' | 'video'; url: string }

function catalogMime(type: string) {
  const mime = type.toLowerCase().split(';', 1)[0].trim()
  return /^(?:[a-z0-9.+-]+\/[a-z0-9.+-]+|image|video|audio|font)$/.test(mime) ? mime : 'application/octet-stream'
}

async function publicMediaDetails({ db, siteId }: CanvasAccess, rows: Listed[], signal: AbortSignal) {
  const wanted = new Map(rows.filter(a => a.public_media && !a.insertable &&
    ['image', 'video'].includes(catalogAssetKind(catalogMime(a.file_type)))).map(a => [a.id, catalogMime(a.file_type)]))
  const details = new Map<string, { preview: PublicPreview | null; original: ReturnType<typeof publicLibraryOriginal> }>()
  if (!wanted.size) return details

  // Only these IDs from the authorized page, not a supplied list or a second unpaged library scan.
  // Use the existing user-scoped assets relation, not a public RPC returning unvalidated URLs.
  const { data, error } = await db.from('assets')
    .select('id,site_id,is_public,file_type,file_size,file_path,thumbnail:metadata->>thumbnail_url,cover:metadata->>cover_url,poster:metadata->>poster_url')
    .eq('site_id', siteId).eq('is_public', true).in('id', [...wanted.keys()]).limit(wanted.size).abortSignal(signal)
  if (error) fail(error.code === '42501' ? 'forbidden' : 'unavailable')
  if (!Array.isArray(data)) fail('unavailable')
  for (const a of data) {
    if (!wanted.has(a.id) || a.site_id !== siteId || a.is_public !== true ||
        typeof a.file_type !== 'string' || catalogMime(a.file_type) !== wanted.get(a.id)) continue
    const kind = catalogAssetKind(catalogMime(a.file_type))
    const still = [a.thumbnail, a.cover, a.poster, ...(kind === 'image' ? [a.file_path] : [])]
      .map(url => safePublicPreviewUrl(url, 'image')).find(url => url !== null)
    let preview: PublicPreview | null = null
    if (still) preview = { type: 'image', url: still }
    else if (kind === 'video') {
      const video = safePublicPreviewUrl(a.file_path, 'video')
      if (video) preview = { type: 'video', url: video }
    }
    details.set(a.id, { preview, original: publicLibraryOriginal(a.file_path, a.file_type, a.file_size) })
  }
  return details
}

export function listLibraryAssets(request: Request) {
  return withCanvasAccess(request, async access => {
    const q = queryParams(request, ['query', 'after'])
    const query = (q.get('query') ?? '').trim()
    if (query.length > 200 || query.includes('\0')) fail('invalid_input')
    const args = { p_site_id: access.siteId, p_query: query, p_after: q.has('after') ? requireUuid(q.get('after')) : null,
      p_limit: pageSize } satisfies CanvasMediaRpcArgs['canvas_asset_catalog']
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)])
    const { data, error } = await access.db.rpc('canvas_asset_catalog', args).abortSignal(signal)
    if (error) fail(error.code === '42501' ? 'forbidden' : 'unavailable')
    if (data?.error?.code === 'forbidden') fail('forbidden')
    const result = page.parse(data)
    // The catalog's verified-source flag is for legacy revision pins. Display-only media
    // needs current, readable object metadata, not an attester or a thumbnail.
    const idsFor = (kind: 'video' | 'image', supports: (mime: string) => boolean, limit: number) => result.items.flatMap(a => {
      if (a.public_media) return a.import_copy_id && a.import_copy_id !== a.id && catalogAssetKind(catalogMime(a.file_type)) === kind ? [a.import_copy_id] : []
      return supports(a.file_type) && a.file_size !== null && a.file_size > 0 && a.file_size <= limit ? [a.id] : []
    })
    const videoIds = idsFor('video', isWorkspaceVideoMime, maxCanvasVideoBytes)
    const imageIds = idsFor('image', isWorkspaceImageMime, maxCanvasImageBytes)
    const [videos, images, details] = await Promise.all([readWorkspaceVideos(access, videoIds, signal),
      readWorkspaceImages(access, imageIds, signal), publicMediaDetails(access, result.items, signal)])
    return canvasJson({ items: result.items.map(a => {
      const mime = catalogMime(a.file_type)
      if (a.public_media) {
        const detail = details.get(a.id), original = detail?.original, preview = detail?.preview ?? null
        const copy = a.import_copy_id && (videos.get(a.import_copy_id) ?? images.get(a.import_copy_id))
        if (original && copy && copy.id !== a.id && copy.mime === original.mime && (original.size === null || original.size === copy.bytes)) {
          return { id: copy.id, sourceId: a.id, name: a.name, mime: copy.mime, kind: assetKind(copy.mime), insertable: true, preview,
            ...(isWorkspaceImageMime(copy.mime) ? { workspaceImageDigest: copy.digest } : { workspaceVideoDigest: copy.digest }) }
        }
        return { id: a.id, name: a.name, mime, kind: catalogAssetKind(mime), insertable: false, preview,
          ...(original && result.can_upload && { importable: true }) }
      }
      const media = videos.get(a.id) ?? images.get(a.id)
      const digest = media?.mime === mime && media.bytes === a.file_size ? media.digest : null
      const workspaceCandidate = isWorkspaceVideoMime(mime) || isWorkspaceImageMime(mime) && imageIds.includes(a.id)
      const insertable = workspaceCandidate ? !!digest : a.insertable
      return { id: a.id, name: a.name, mime, kind: insertable ? assetKind(mime) : catalogAssetKind(mime), insertable,
        ...(digest && (isWorkspaceImageMime(mime) ? { workspaceImageDigest: digest } : { workspaceVideoDigest: digest })),
        preview: insertable && a.insertable && canReadThumbnail(mime, a.file_size) ? { type: 'private' } : null }
    }), next: result.next, can_upload: result.can_upload, ...(!result.can_upload && { upload_block: 'permission_denied' }),
      ...(!sourceAttesterConfigured() && { workspace_media_only: true }) })
  })
}