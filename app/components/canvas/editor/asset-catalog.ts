import { z } from 'zod'
import { readLimitedRequestBody } from '@/lib/http/read-limited-request-body'

export const catalogRoot = '/api/canvases/library-assets'
export const binAsset = z.object({ id: z.string().uuid(), name: z.string(), mime: z.string(), kind: z.enum(['image','svg','video','audio','font','file']) })
const preview = z.discriminatedUnion('type', [z.object({ type: z.literal('private') }), z.object({ type: z.literal('image'), url: z.string().url() }), z.object({ type: z.literal('video'), url: z.string().url() })])
const catalogAsset = binAsset.extend({ insertable: z.boolean(), preview: preview.nullable() })
export const catalogPage = z.object({ items: z.array(catalogAsset).max(24), next: z.string().uuid().nullable(), can_upload: z.boolean() })
export type CatalogAsset = z.infer<typeof catalogAsset>
export type CatalogPage = z.infer<typeof catalogPage>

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