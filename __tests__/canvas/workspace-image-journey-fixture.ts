import sharp from 'sharp'
import type { BrowserContext } from 'playwright'
import { GET as catalog } from '@/app/api/canvases/library-assets/route'
import { POST as importOriginal } from '@/app/api/canvases/library-assets/[assetId]/import/route'
import { POST as command } from '@/app/api/canvases/[canvasId]/commands/route'
import { GET as snapshot } from '@/app/api/canvases/[canvasId]/route'
import { GET as image } from '@/app/api/canvases/[canvasId]/versions/[version]/workspace-images/[assetId]/route'
import { origin } from '../../scripts/e2e/canvas-offline/requests.cjs'
import ids from '../../scripts/e2e/canvas-offline/identity.json'
import { sha256, workspaceJourneyStore } from './workspace-video-journey-fixture'

export const editor = `${origin}/canvas/${ids.id}`, api = `/api/canvases/${ids.id}`, library = '/api/canvases/library-assets'
const publicRoot = `https://db.makinari.com/storage/v1/object/public/assets/${ids.site}/`
export const posterUrl = publicRoot + 'shelf-poster.png'
export const size = { width: 720, height: 480 }

export async function imageJourneyStore() {
  // Two single-pixel lines distinguish the original from even a correctly upscaled preview.
  const rgba = Buffer.alloc(size.width * size.height * 4)
  for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) {
    rgba.set(x === 359 || y === 478 ? [221, 37, 18, 255] : [16, 95, 178, 255], (y * size.width + x) * 4)
  }
  const raster = sharp(rgba, { raw: { ...size, channels: 4 } })
  const formats = ['png', 'jpeg', 'webp'] as const
  const rows = await Promise.all(formats.map(async (format, index) => {
    const bytes = await raster.clone().toFormat(format).toBuffer(), name = `Registration plate.${format}`
    return { bytes, row: { id: `40000000-0000-4000-8000-00000000000${index + 1}`, name, site_id: ids.site, is_public: true,
      file_type: `image/${format}`, file_size: bytes.length, file_path: publicRoot + encodeURIComponent(name), thumbnail: posterUrl } }
  }))
  const poster = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#ff00ff' } }).png().toBuffer()
  const publicRows = rows.map(({ row }) => row)
  const store = workspaceJourneyStore('Offline image studio', ({ p_query = '', p_limit }, imports) => publicRows.filter(row => row.name.toLowerCase().includes(p_query.toLowerCase()))
    .slice(0, p_limit).map(({ id, name, file_type, file_size }) => ({ id, name, file_type, file_size, public_media: true, insertable: false, import_copy_id:imports.get(id) })))

  // Both public lookups use the same rows. Do not supply an importable flag, an image
  // receipt, a snapshot containing the layer or canned bytes for the revision image GET.
  function from(table: string) {
    if (table !== 'assets') throw Error(`Unexpected table: ${table}`)
    let found = publicRows.slice()
    type Field = keyof (typeof found)[number]
    const query = {
      select: () => query,
      eq(field: Field, value: unknown) { found = found.filter(row => row[field] === value); return query },
      in(field: Field, values: unknown[]) { found = found.filter(row => values.includes(row[field])); return query },
      limit(count: number) { found = found.slice(0, count); return query },
      abortSignal(signal: AbortSignal) {
        signal.throwIfAborted()
        return { data: found, error: null, maybeSingle: () => ({ data: found.length === 1 ? found[0] : null, error: null }) }
      },
    }
    return query
  }
  return { db: { ...store.db, from }, revisions: store.revisions, rows: publicRows, original: rows[0], pixelHash: sha256(rgba), poster }
}

// Dispatch actual browser requests, not replacement API responses. Everything outside
// these handlers (other than the single shelf poster) is still denied by the offline shell.
async function dispatch(request: Request) {
  const { pathname } = new URL(request.url), params = Promise.resolve({ canvasId: ids.id })
  if (request.method === 'GET' && pathname === library) return catalog(request)
  if (request.method === 'GET' && pathname === api) return snapshot(request, { params })
  if (request.method === 'POST' && pathname === `${api}/commands`) return command(request, { params })
  const source = pathname.match(/^\/api\/canvases\/library-assets\/([^/]+)\/import$/)
  if (request.method === 'POST' && source) return importOriginal(request, { params: Promise.resolve({ assetId: source[1] }) })
  const pinned = pathname.match(/^\/api\/canvases\/([^/]+)\/versions\/(\d+)\/workspace-images\/([^/]+)$/)
  if (request.method === 'GET' && pinned) {
    const [, canvasId, version, assetId] = pinned
    return image(request, { params: Promise.resolve({ canvasId, version, assetId }) })
  }
  throw Error(`Unexpected API request: ${request.method} ${pathname}`)
}

export async function installImageRoutes(context: BrowserContext, poster: Buffer, errors: string[]) {
  await context.route(posterUrl, async route => {
    const req = route.request()
    if (req.method() !== 'GET' || req.resourceType() !== 'image' || req.frame().parentFrame()) {
      errors.push('The public poster was requested outside the asset shelf'); return route.abort()
    }
    await route.fulfill({ contentType: 'image/png', body: poster, headers: { 'access-control-allow-origin': origin } })
  })
  await context.route(`${origin}/api/**`, async route => {
    const req = route.request(), url = new URL(req.url())
    try {
      const headers = new Headers(await req.allHeaders())
      headers.set('host', url.host) // Normally set by the listener.
      if (headers.get('x-canvas-expected-site') !== ids.site || headers.get('x-canvas-expected-actor') !== ids.actor) throw Error('Missing Canvas scope')
      const data = req.postDataBuffer()
      const response = await dispatch(new Request(url, { method: req.method(), headers, body: data && new Uint8Array(data) }))
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) })
    } catch (error) { errors.push(`${req.method()} ${url.pathname}: ${error}`); await route.abort() }
  })
}
