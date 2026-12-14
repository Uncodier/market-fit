import 'server-only'
import { z } from 'zod'
import { canvasJson, fail, requireUuid, withCanvasAccess, type CanvasAccess } from '../api/server'
import { queryParams } from '../api/input'
import { safePublicPreviewUrl } from '../public-preview-url'
import { assetKind, type CanvasAssetKind } from '../source-formats'
import { canReadThumbnail } from './thumbnail-formats'
import type { CanvasMediaRpcArgs } from './rpc-types'

const pageSize = 24
const row = z.object({
  // Postgres bounds these text fields in code points; astral characters use two UTF-16 units.
  id: z.string().uuid(), name: z.string().max(400), file_type: z.string().max(256), file_size: z.number().nullable(),
  insertable: z.boolean(), public_media: z.boolean(),
})
const page = z.object({ items: z.array(row).max(pageSize), next: z.string().uuid().nullable(), can_upload: z.boolean() })
type Listed = z.infer<typeof row>
type PublicPreview = { type: 'image' | 'video'; url: string }

function catalogMime(type: string) {
  const mime = type.toLowerCase().split(';', 1)[0].trim()
  return /^(?:[a-z0-9.+-]+\/[a-z0-9.+-]+|image|video|audio|font)$/.test(mime) ? mime : 'application/octet-stream'
}

function catalogKind(mime: string): CanvasAssetKind {
  const kind = assetKind(mime)
  if (kind !== 'file') return kind
  // A browse-only MOV, AVIF or TTF gets its actual type tile; this isn't a renderer whitelist.
  const major = mime.split('/')[0]
  return major === 'video' || major === 'image' || major === 'audio' || major === 'font' ? major : 'file'
}

async function publicPreviews({ db, siteId }: CanvasAccess, rows: Listed[], signal: AbortSignal) {
  const wanted = new Map(rows.filter(a => a.public_media && !a.insertable &&
    ['image', 'video'].includes(catalogKind(catalogMime(a.file_type)))).map(a => [a.id, catalogMime(a.file_type)]))
  const previews = new Map<string, PublicPreview>()
  if (!wanted.size) return previews

  // Only these IDs from the authorized page, not a supplied list or a second unpaged library scan.
  // Use the existing user-scoped assets relation, not a public RPC returning unvalidated URLs.
  const { data, error } = await db.from('assets')
    .select('id,site_id,is_public,file_type,file_path,thumbnail:metadata->>thumbnail_url,cover:metadata->>cover_url,poster:metadata->>poster_url')
    .eq('site_id', siteId).eq('is_public', true).in('id', [...wanted.keys()]).limit(wanted.size).abortSignal(signal)
  if (error) fail(error.code === '42501' ? 'forbidden' : 'unavailable')
  if (!Array.isArray(data)) fail('unavailable')
  for (const a of data) {
    if (!wanted.has(a.id) || a.site_id !== siteId || a.is_public !== true ||
        typeof a.file_type !== 'string' || catalogMime(a.file_type) !== wanted.get(a.id)) continue
    const kind = catalogKind(catalogMime(a.file_type))
    const still = [a.thumbnail, a.cover, a.poster, ...(kind === 'image' ? [a.file_path] : [])]
      .map(url => safePublicPreviewUrl(url, 'image')).find(url => url !== null)
    if (still) previews.set(a.id, { type: 'image', url: still })
    else if (kind === 'video') {
      const video = safePublicPreviewUrl(a.file_path, 'video')
      if (video) previews.set(a.id, { type: 'video', url: video })
    }
  }
  return previews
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
    const previews = await publicPreviews(access, result.items, signal)
    return canvasJson({ items: result.items.map(a => {
      const mime = catalogMime(a.file_type)
      const insertable = a.insertable && !a.public_media
      return { id: a.id, name: a.name, mime, kind: insertable ? assetKind(mime) : catalogKind(mime), insertable,
        preview: insertable ? (canReadThumbnail(mime, a.file_size) ? { type: 'private' } : null) : previews.get(a.id) ?? null }
    }), next: result.next, can_upload: result.can_upload && process.env.CANVAS_SOURCE_ATTESTATION_ENABLED === 'true' })
  })
}