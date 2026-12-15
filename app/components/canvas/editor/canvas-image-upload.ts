import { identifyCanvasUpload, isWorkspaceImageMime, workspaceImageMimes } from '@/lib/canvas/source-formats'
import { frameAssetBytes, maxCanvasRasterBytes } from '@/lib/canvas/frame-assets'
import { saveDemoImage } from '@/app/canvas/demo/recorded-media'
import { binAsset, catalogRoot } from './asset-catalog'

export type ImageUploadTarget = { demoSite: string } | { site: string; actor: string }
export const canvasImageAccept = workspaceImageMimes.join(',')

export async function uploadCanvasImage(file: File, key: string, target: ImageUploadTarget, signal: AbortSignal) {
  if (!file.size || file.size > maxCanvasRasterBytes) throw new Error('Choose a non-empty image of at most 8 MiB.')
  const name = file.name.trim()
  if (!name || name.length > 200 || /[\x00-\x1f\x7f]/.test(name)) throw new Error('Choose a file with a valid name of at most 200 characters.')
  const raw = new Uint8Array(await file.arrayBuffer())
  const mime = identifyCanvasUpload(raw, '').mime
  signal.throwIfAborted()
  if (!isWorkspaceImageMime(mime)) throw new Error('Choose a PNG, JPEG, or WebP image.')

  let bytes: ArrayBuffer, image: Blob, width: number, height: number
  try {
    bytes = frameAssetBytes('image', mime, raw)
    image = new Blob([bytes], { type: mime })
    const decoded = await createImageBitmap(image)
    width = decoded.width; height = decoded.height; decoded.close()
  } catch {
    throw new Error('Choose a readable, static image no larger than 16 megapixels.')
  }
  signal.throwIfAborted()

  if ('demoSite' in target) {
    const asset = await saveDemoImage(target.demoSite, { id: key, name, mime, kind: 'image' }, bytes)
    return { asset, width, height }
  }
  const response = await fetch(catalogRoot, {
    method: 'POST', credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error', body: image,
    headers: { 'Content-Type': mime, 'X-Canvas-Image-Mode': 'workspace', 'X-Canvas-Filename': encodeURIComponent(name), 'Idempotency-Key': key,
      'X-Canvas-Expected-Site': target.site, 'X-Canvas-Expected-Actor': target.actor }, signal,
  })
  if (!response.ok) throw new Error(response.status === 403
    ? 'You do not have permission to upload images in this workspace.' : 'Could not confirm the upload. Retry the same image.')
  const asset = binAsset.parse(await response.json())
  if (asset.id !== key || asset.kind !== 'image' || asset.mime !== mime) throw new Error('The saved asset does not match this image.')
  return { asset, width, height }
}