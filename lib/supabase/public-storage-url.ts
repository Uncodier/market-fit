import { MAKINARI_ORIGIN, legacyStorageOrigin, publicOrigins } from './public-origins.cjs'

export const OBJECT_PREFIX = '/storage/v1/object/public/'
export const RENDER_PREFIX = '/storage/v1/render/image/public/'
const publicOptions = new Set(['width', 'height', 'quality', 'resize', 'format', 'download', 'cacheNonce'])

/** Only the two public delivery endpoints emitted by StorageFileApi.getPublicUrl. A key is opaque. */
export function publicStorageDelivery(value: string): URL | null {
  if (/[\s\\#\x00-\x1f\x7f]/u.test(value)) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    const prefix = [OBJECT_PREFIX, RENDER_PREFIX].find(candidate => url.pathname.startsWith(candidate))
    if (!prefix) return null
    // Compare raw origin and path before URL normalization; never transform a different object.
    if (value.slice(0,url.origin.length).toLowerCase() !== url.origin ||
        value.slice(url.origin.length).split('?', 1)[0] !== url.pathname) return null
    const parts = url.pathname.slice(prefix.length).split('/')
    if (parts.length < 2 || parts.some(part => {
      const segment = decodeURIComponent(part)
      // A literal percent is part of the key unless another decode could reinterpret an escape.
      return !segment || segment === '.' || segment === '..' || /%[\da-f]{2}/iu.test(segment) ||
        /[/\\?#\x00-\x1f\x7f]/u.test(segment)
    })) return null
    for (const key of url.searchParams.keys()) if (!publicOptions.has(key)) return null
    return url
  } catch { return null }
}

/** Presentation only. Never forward signed URLs, tokens or non-Storage requests to another origin. */
export function canonicalPublicStorageUrl(value: string): string {
  const legacy = legacyStorageOrigin()
  if (!legacy || value.slice(0, legacy.length + 1).toLowerCase() !== `${legacy}/`) return value
  return publicStorageDelivery(value)?.origin === legacy ? MAKINARI_ORIGIN + value.slice(legacy.length) : value
}

/** Client display helper; the proxy separately authorizes each destination and redirect. */
export function displayVideoUrl(value: string): string {
  const candidate = canonicalPublicStorageUrl(value)
  try {
    const url = new URL(candidate)
    if (!url.username && !url.password && publicOrigins().includes(url.origin) && url.pathname.startsWith('/storage/v1/')) {
      return `/api/assets/proxy?url=${encodeURIComponent(candidate)}`
    }
  } catch { /* Relative and external media keep their existing display semantics. */ }
  return candidate
}