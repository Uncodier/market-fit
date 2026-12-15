import Dexie, { type Table } from 'dexie'
import { assetKind, identifyCanvasUpload, type CanvasBinAsset } from '@/lib/canvas/source-formats'
import { frameAssetBytes } from '@/lib/canvas/frame-assets'
import { videoDisplaySize } from '@/lib/canvas/media/video-display-size'
import { isKnownDemoSite } from '@/lib/demo-data/registry'

export type DemoLocalAsset = CanvasBinAsset & { importedAt?: number }
type StoredAsset = DemoLocalAsset & { scope: string; bytes: ArrayBuffer }
const maxFileBytes = 16 * 1024 * 1024
// Keep the existing database and tab keys so saved recording clips remain playable.
const db = new Dexie('makinari-canvas-demo-recordings')
db.version(1).stores({ recordings: '[scope+id], scope' })
const assets: Table<StoredAsset, [string, string]> = db.table('recordings')

export class DemoAssetError extends Error {}

function scopeFor(site: string) {
  if (!isKnownDemoSite(site)) throw new DemoAssetError('Local assets are only available in the demo.')
  const key = `canvas:demo:recordings:${site}`
  let token = sessionStorage.getItem(key)
  if (!token) { token = crypto.randomUUID(); sessionStorage.setItem(key, token) }
  return `${site}:${token}`
}

export async function saveDemoRecording(site: string, id: string, file: File, kind: 'audio' | 'video'): Promise<CanvasBinAsset> {
  if (!file.size || file.size > maxFileBytes) throw new Error('Choose a recording of at most 16 MiB.')
  const scope = scopeFor(site)
  const bytes = await file.arrayBuffer()
  const { mime } = identifyCanvasUpload(new Uint8Array(bytes, 0, Math.min(32, bytes.byteLength)), file.type)
  if (!mime.startsWith(`${kind}/`)) throw new Error('This recording format is not supported by Canvas.')
  const asset = { id, name: file.name, mime, kind, ...(kind === 'video' && { videoSize: videoDisplaySize(new Uint8Array(bytes), mime) }) }
  await saveLocalAsset(scope, asset, bytes)
  return asset
}

export async function importDemoAsset(site: string, file: File): Promise<CanvasBinAsset> {
  if (!file.size || file.size > maxFileBytes) throw new DemoAssetError('Choose a non-empty file of at most 16 MiB.')
  const name = file.name.trim()
  if (!name || name.length > 200 || /[\x00-\x1f\x7f]/.test(name)) throw new DemoAssetError('Choose a file with a valid name of at most 200 characters.')
  const scope = scopeFor(site)
  const bytes = await file.arrayBuffer()
  const { mime } = identifyCanvasUpload(new Uint8Array(bytes), file.type.split(';')[0].toLowerCase())
  const kind = assetKind(mime)
  if (kind !== 'file') {
    try { frameAssetBytes(kind, mime, new Uint8Array(bytes)) }
    catch { throw new DemoAssetError('This file cannot be rendered in Canvas. Choose another file.') }
  }
  const asset = { id: crypto.randomUUID(), name, mime, kind, importedAt: Date.now(),
    ...(kind === 'video' && { videoSize: videoDisplaySize(new Uint8Array(bytes), mime) }) }
  await saveLocalAsset(scope, asset, bytes)
  return asset
}

/** Receives an already decoded and bounded raster from the Insert image dialog. */
export async function saveDemoImage(site: string, image: CanvasBinAsset & { kind: 'image' }, bytes: ArrayBuffer) {
  const asset = { ...image, importedAt: Date.now() }
  await saveLocalAsset(scopeFor(site), asset, bytes)
  return asset
}

async function saveLocalAsset(scope: string, asset: DemoLocalAsset, bytes: ArrayBuffer) {
  await db.transaction('rw', assets, async () => {
    if (await assets.get([scope, asset.id])) return
    let total = bytes.byteLength
    await assets.each(item => { total += item.bytes.byteLength })
    if (total > 64 * 1024 * 1024) throw new DemoAssetError('Local demo asset storage is full.')
    await assets.add({ ...asset, scope, bytes })
  })
}

export async function listDemoLocalAssets(site: string): Promise<DemoLocalAsset[]> {
  const rows = await assets.where('scope').equals(scopeFor(site)).toArray()
  return rows.map(({ id, name, mime, kind, importedAt, videoSize }) => ({ id, name, mime, kind, importedAt, videoSize }))
    .sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0))
}

export async function readDemoLocalAsset(site: string, id: string) {
  return assets.get([scopeFor(site), id])
}