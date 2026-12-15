import type { CanvasBinAsset } from '@/lib/canvas/source-formats'
import { binAsset, catalogRoot } from './asset-catalog'

export class AssetUploadError extends Error {
  constructor(readonly status: number) { super('Could not confirm the asset upload.') }
}

type Options = {
  actor: string; site: string; key: string; signal: AbortSignal
  onProgress: (percent: number | null) => void
}

/** Upload events measure bytes sent, not server-side verification. Only a matching receipt completes the upload. */
export function uploadLibraryAsset(file: File, { actor, site, key, signal, onProgress }: Options): Promise<CanvasBinAsset> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) throw new DOMException('Upload aborted.', 'AbortError')
    const request = new XMLHttpRequest()
    const endpoint = new URL(catalogRoot, window.location.origin).href
    request.open('POST', endpoint)
    request.timeout = 120_000
    request.responseType = 'json'
    request.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    request.setRequestHeader('X-Canvas-Image-Mode', 'workspace')
    request.setRequestHeader('X-Canvas-Filename', encodeURIComponent(file.name))
    request.setRequestHeader('Idempotency-Key', key)
    request.setRequestHeader('X-Canvas-Expected-Site', site)
    request.setRequestHeader('X-Canvas-Expected-Actor', actor)
    request.upload.onprogress = event => {
      onProgress(event.lengthComputable && event.total > 0 ? Math.min(100, Math.floor(event.loaded * 100 / event.total)) : null)
    }
    request.upload.onload = () => onProgress(100)
    request.onload = () => {
      const receipt = binAsset.safeParse(request.response)
      if (request.status === 201 && request.responseURL === endpoint && receipt.success && receipt.data.id === key) resolve(receipt.data)
      else reject(new AssetUploadError(request.status))
    }
    request.onerror = request.ontimeout = () => reject(new AssetUploadError(0))
    request.onabort = () => reject(new DOMException('Upload aborted.', 'AbortError'))
    const abort = () => request.abort()
    signal.addEventListener('abort', abort, { once: true })
    request.onloadend = () => signal.removeEventListener('abort', abort)
    try { request.send(file) } catch (error) { signal.removeEventListener('abort', abort); reject(error) }
  })
}