// Shared by next.config.js, middleware and browser bundles. Only public, build-time inputs here.
const MAKINARI_ORIGIN = 'https://db.makinari.com'
const HOSTED_SUFFIX = '.supabase.co'

/** Pinned first-party gateway or one explicitly configured hosted project. This is not a client URL validator. */
function supportedOrigin(value) {
  if (typeof value !== 'string' || value.length > 262 || /[^\x21-\x7e]/.test(value)) return null
  try {
    const url = new URL(value)
    // Accept case-insensitive DNS, not ports/userinfo/path/escapes normalized away by URL.
    const raw = value.toLowerCase()
    if (url.protocol !== 'https:' || (raw !== url.origin && raw !== `${url.origin}/`)) return null
    if (url.origin === MAKINARI_ORIGIN) return url.origin
    if (!url.hostname.endsWith(HOSTED_SUFFIX)) return null
    const label = url.hostname.slice(0, -HOSTED_SUFFIX.length)
    return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) ? url.origin : null
  } catch { return null }
}

function publicOrigins(value = process.env.NEXT_PUBLIC_SUPABASE_URL) {
  const endpoint = supportedOrigin(value)
  return endpoint && endpoint !== MAKINARI_ORIGIN ? [MAKINARI_ORIGIN, endpoint] : [MAKINARI_ORIGIN]
}

// An old project may be a source of persisted public media, never a second Auth/REST/Realtime endpoint.
function legacyStorageOrigin() {
  const value = process.env.NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN
  if (supportedOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL) !== MAKINARI_ORIGIN || typeof value !== 'string') return null
  const legacy = supportedOrigin(value)
  return legacy === MAKINARI_ORIGIN ? null : legacy
}

function storagePolicyOrigins() {
  const legacy = legacyStorageOrigin()
  return [...new Set([...publicOrigins(), ...(legacy ? [legacy] : [])])]
}

function supabaseConnectSources() {
  return publicOrigins().flatMap(origin => [origin, origin.replace(/^https:/, 'wss:')]).join(' ')
}

/** Production browser keys and origins are baked into the bundle; block stale Vercel builds before shipping. */
function checkProductionWebOrigin(env) {
  if ((env.VERCEL_ENV === 'production' || env.VERCEL_TARGET_ENV === 'production') &&
      ![MAKINARI_ORIGIN, `${MAKINARI_ORIGIN}/`].includes(env.NEXT_PUBLIC_SUPABASE_URL)) {
    throw new Error('Production NEXT_PUBLIC_SUPABASE_URL must be https://db.makinari.com')
  }
}

module.exports = { MAKINARI_ORIGIN, supportedOrigin, publicOrigins, legacyStorageOrigin, storagePolicyOrigins, supabaseConnectSources, checkProductionWebOrigin }