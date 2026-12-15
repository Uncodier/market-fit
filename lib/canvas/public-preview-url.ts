const buckets = new Set(['assets','generative_images','generative_videos'])

function approvedHost(host: string) {
  if (host === 'db.makinari.com') return true
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!configured || !/^[a-z0-9-]+\.supabase\.co$/.test(host)) return false
  return new URL(configured).href === `https://${host}/`
}

export function parsePublicStorageObject(value: unknown) {
  if (typeof value !== 'string' || value.length > 4096 || /[\s\\?#\x00-\x1f\x7f]/u.test(value)) return null
  const rawPath = /^https:\/\/[^/]+\/(.+)$/i.exec(value)?.[1]
  if (!rawPath) return null
  try {
    const url = new URL(value)
    if (url.username || url.password || url.port || !approvedHost(url.hostname)) return null
    // Validate the original path, before URL's dot-segment normalization.
    const parts = rawPath.split('/').map(decodeURIComponent)
    if (parts.length < 6 || parts.slice(0,4).join('/') !== 'storage/v1/object/public' || !buckets.has(parts[4]) ||
      parts.some(p => !p || p === '.' || p === '..' || /[\\/%?#\x00-\x1f\x7f]/u.test(p))) return null
    return { url, parts }
  } catch { return null }
}

/** A browser poster, never an import or a proxy target. */
export function safePublicPreviewUrl(value: unknown, type: 'image' | 'video'): string | null {
  const object = parsePublicStorageObject(value)
  const suffix = type === 'image' ? /\.(?:jpe?g|png|webp|gif|avif)$/i : /\.(?:mp4|webm|mov|m4v)$/i
  return object && suffix.test(object.parts[object.parts.length-1]) ? object.url.href : null
}