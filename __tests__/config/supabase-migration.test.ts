/** @jest-environment node */
import { canonicalPublicStorageUrl, displayVideoUrl } from '@/lib/supabase/public-storage-url'
import { checkProductionWebOrigin, supportedOrigin, supabaseConnectSources, storagePolicyOrigins } from '@/lib/supabase/public-origins.cjs'
import { optimizeForPreset } from '@/app/lib/optimize-storage-image'
import { realImageUrl } from '@/app/lib/image-utils'
import { sessionCookieNamesForRecovery } from '@/lib/supabase/auth-cookies'
import nextConfig from '../../next.config'
import { hasRemoteMatch } from 'next/dist/shared/lib/match-remote-pattern'
import { StorageClient } from '@supabase/storage-js'

const gateway = 'https://db.makinari.com'
const historical = 'https://former-project.supabase.co'
const storage = '/storage/v1/object/public/assets/file%20name.mp4'
const env = { ...process.env }

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = gateway
  process.env.NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN = historical
})
afterEach(() => { process.env = { ...env } })

it('moves the real SDK public URL including its optional cache nonce, without changing the encoded key/query', () => {
  const options = { cacheNonce: 'v2+3', download: 'my cover.png', transform: { width: 128 } }
  const asset = (origin: string) => new StorageClient(`${origin}/storage/v1`).from('assets')
    .getPublicUrl('covers/first page.png', options).data.publicUrl
  expect(canonicalPublicStorageUrl(asset(historical))).toBe(asset(gateway))
  expect(canonicalPublicStorageUrl(asset(historical) + '&token=opaque')).toBe(asset(historical) + '&token=opaque')
})

it('matches the SDK origin when a hosted preview uses mixed-case DNS labels', () => {
  const configured = 'https://FORMER-project.supabase.co/'
  process.env.NEXT_PUBLIC_SUPABASE_URL = configured
  expect(supportedOrigin(configured)).toBe(new URL(configured).origin)
  expect(supabaseConnectSources().split(' ')).toContain('wss://former-project.supabase.co')
})

it.each(['100% cotton.png', "l'été.png", '日本語/first page.png', 'covers/storage/v1/object/public/archive.png'])(
  'preserves the SDK key and delivery query for %s on both public endpoints', key => {
    for (const transform of [undefined, { width: 64 }]) {
      const asset = (origin: string) => new StorageClient(`${origin}/storage/v1`).from('assets')
        .getPublicUrl(key, { transform, download: 'my file.png', cacheNonce: 'v2+3' }).data.publicUrl
      expect(canonicalPublicStorageUrl(asset(historical))).toBe(asset(gateway))
    }
  },
)

it('rewrites only first-party persisted public media; existing rows need not be rewritten to render here', () => {
  const original = historical + storage + '?download=my%20file'
  const canonical = gateway + storage + '?download=my%20file'
  expect(canonicalPublicStorageUrl(original)).toBe(canonical)
  expect(realImageUrl(original)).toBe(canonical)
  expect(optimizeForPreset(original, 'thumb')).toContain(`${gateway}/storage/v1/render/image/public/`)
  expect(displayVideoUrl(original)).toBe(`/api/assets/proxy?url=${encodeURIComponent(canonical)}`)
  expect(displayVideoUrl(`https://other.supabase.co${storage}`)).toBe(`https://other.supabase.co${storage}`)
})

it.each([
  `${historical}.example.test${storage}`, `https://foreign.example.test/?asset=${historical}${storage}`,
  `https://user@former-project.supabase.co${storage}`, `http://former-project.supabase.co${storage}`,
  `${historical}/storage/v1/object/sign/assets/file?token=opaque`, `${historical}/auth/v1/user`,
  `${historical}${storage}?token=opaque`, `${historical}${storage}#auth`,
  `${historical}${storage}#`, `${historical}${storage}?cacheNonce=revision&signature=opaque`,
  `${historical}${storage}/../a`, `${historical}${storage}/%2e%2e/a`, `${historical}${storage}/%252f`,
  `${historical}${storage}/%252e%252e`, `${historical}${storage}/%255C`, `${historical}${storage}/bad%`,
])('does not rebind a foreign, signed, noncanonical or nonpublic URL', value => {
  expect(canonicalPublicStorageUrl(value)).toBe(value)
  expect(displayVideoUrl(value)).toBe(value)
})

it('does not rewrite when the alias is missing or the client points at another project', () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN
  expect(realImageUrl(historical + storage)).toBe(historical + storage)
  process.env.NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN = historical
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://other-project.supabase.co'
  expect(realImageUrl(historical + storage)).toBe(historical + storage)
  expect(supabaseConnectSources()).toContain('wss://other-project.supabase.co')
})

it('separates legacy media permissions from active HTTP and Realtime credentials', () => {
  expect(storagePolicyOrigins()).toEqual([gateway, historical])
  expect(supabaseConnectSources()).toBe(`${gateway} wss://db.makinari.com`)
  expect(supabaseConnectSources()).not.toContain('supabase.co')
  for (const value of ['http://db.makinari.com', `${historical}/rest/v1`, `${historical}?x`,
    'https://*.supabase.co', 'https://not-our-azure.example', `${gateway}:8080`, `${historical}\n`,
    `${historical}:443`, `${historical}/.`, 'https://nested.project.supabase.co',
    `https://${'a'.repeat(64)}.supabase.co`]) {
    expect(supportedOrigin(value)).toBeNull()
  }
})

it('blocks new Vercel production bundles with a direct project URL, without forcing preview/QA to use production', () => {
  for (const url of [historical, '', 'http://127.0.0.1:54323', `${gateway}/untrusted`, gateway.toUpperCase()]) {
    expect(() => checkProductionWebOrigin({ VERCEL_ENV:'production', NEXT_PUBLIC_SUPABASE_URL:url })).toThrow()
  }
  expect(() => checkProductionWebOrigin({ VERCEL_ENV:'production', NEXT_PUBLIC_SUPABASE_URL:gateway })).not.toThrow()
  expect(() => checkProductionWebOrigin({ VERCEL_TARGET_ENV:'production', NEXT_PUBLIC_SUPABASE_URL:historical })).toThrow()
  expect(() => checkProductionWebOrigin({ VERCEL_ENV:'preview', NEXT_PUBLIC_SUPABASE_URL:historical })).not.toThrow()
})

it('clears old and new session and verifier chunks, without touching unrelated cookies', () => {
  const names = ['sb-former-project-auth-token.7','sb-db-auth-token','sb-db-auth-token-code-verifier.0',
    'sb-foreign-auth-token.1','sb-other-preferences','market_fit_demo_site_id','sb-db-auth-token.bad','sb-db-auth-token;bad']
  expect(sessionCookieNamesForRecovery(names.map(name => ({ name })))).toEqual(names.slice(0,3))
})

it('limits Next image delivery to Storage paths and sends API/WebSocket traffic to the gateway', async () => {
  const patterns = nextConfig.images?.remotePatterns ?? []
  expect(hasRemoteMatch([], patterns, new URL(gateway + storage))).toBe(true)
  expect(hasRemoteMatch([], patterns, new URL(`${gateway}/auth/v1/user`))).toBe(false)
  expect(hasRemoteMatch([], patterns, new URL(`https://unrelated.supabase.co${storage}`))).toBe(false)
  const headers = await nextConfig.headers?.() ?? []
  const csp = headers.flatMap(rule => rule.headers).find(h => h.key === 'Content-Security-Policy')!.value
  const connect = csp.split(';').map(d => d.trim()).find(d => d.startsWith('connect-src'))!
  expect(connect).toContain(`${gateway} wss://db.makinari.com`)
  expect(connect).not.toContain('supabase.co')
  expect(csp.split(';').find(d => d.includes('media-src'))).toContain(historical)
})