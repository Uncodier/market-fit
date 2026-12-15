/** @jest-environment node */
import { createHash, randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { GET } from '@/app/api/canvases/library-assets/[assetId]/thumbnail/route'
import { createClient } from '@/lib/supabase/server'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ isUserClientKey: () => true }))

const site = randomUUID(), actor = randomUUID(), id = randomUUID(), obj = randomUUID()
const url = `https://workspace.test/api/canvases/library-assets/${id}/thumbnail`
const scope = { cookie: `mf_current_site_id=${site}`, 'x-canvas-expected-site': site, 'x-canvas-expected-actor': actor }
const ctx = { params: Promise.resolve({ assetId: id }) }
const request = (headers: HeadersInit = scope, query = '') => new Request(url + query, { headers })
const rpc = jest.fn(), source = jest.fn(), auth = jest.fn(), from = jest.fn(), download = jest.fn(), asStream = jest.fn()
const flags = { editor: true, assistant: false, media: false }
const ok = (data: unknown) => ({ data, error: null })
const proof = (bytes: Buffer, mime = 'image/png') => ({ digest: createHash('sha256').update(bytes).digest('hex'), mime, bytes: bytes.length,
  object_id: obj, object_version: 'live-v1' })
const sourceImage = () => sharp({ create: { width: 768, height: 384, channels: 3, background: '#a52a57' } })
let png: Buffer
function stream(bytes: Buffer, open = false) {
  const cancel = jest.fn()
  asStream.mockResolvedValue(ok(new ReadableStream({ start(c) { c.enqueue(bytes); if (!open) c.close() }, cancel })))
  return cancel
}
beforeAll(async () => { png = await sourceImage().png().toBuffer() })
beforeEach(() => {
  jest.resetAllMocks(); auth.mockResolvedValue({ data: { user: { id: actor, role: 'authenticated' } } })
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser: auth }, rpc, storage: { from } })
  rpc.mockImplementation(name => name === 'read_canvas_features' ? ok(flags) : name === 'canvas_library_thumbnail_source' ? { abortSignal: source } : undefined)
  from.mockReturnValue({ download }); download.mockReturnValue({ asStream }); source.mockResolvedValue(ok(proof(png))); stream(png)
})

it.each([['png', 'image/png'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp']] as const)(
  'serves real bounded, unshared WebP pixels for %s after two identical live source checks', async (format, mime) => {
    const bytes = await sourceImage().toFormat(format).toBuffer(), checked = proof(bytes, mime)
    source.mockResolvedValue(ok(checked)); stream(bytes)
    const res = await GET(request(), ctx)
    expect(res.status).toBe(200); expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toBe('private, no-store'); expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin')
    expect(res.headers.get('content-security-policy')).toContain('sandbox'); expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('location')).toBeNull(); expect(res.headers.get('set-cookie')).toBeNull()
    const thumb = Buffer.from(await res.arrayBuffer())
    expect(thumb).not.toEqual(bytes); expect(thumb.length).toBeLessThanOrEqual(256 * 1024); expect(res.headers.get('content-length')).toBe(String(thumb.length))
    const meta = await sharp(thumb).metadata()
    expect(meta).toMatchObject({ format: 'webp', width: 320, height: 160 }); expect(meta.exif).toBeUndefined(); expect(meta.pages ?? 1).toBe(1)
    const rgb = await sharp(thumb).resize(1, 1).raw().toBuffer()
    expect(Math.abs(rgb[0] - 165)).toBeLessThan(8); expect(Math.abs(rgb[1] - 42)).toBeLessThan(8)
    const lookup = ['canvas_library_thumbnail_source', { p_site_id: site, p_asset_id: id }]
    expect(rpc.mock.calls).toEqual([['read_canvas_features', { p_site_id: site }], lookup, lookup])
    expect(source.mock.invocationCallOrder[0]).toBeLessThan(asStream.mock.invocationCallOrder[0])
    expect(source.mock.invocationCallOrder[1]).toBeGreaterThan(asStream.mock.invocationCallOrder[0])
    expect(from.mock.calls).toEqual([['canvas-sources']]); expect(download).toHaveBeenCalledWith(`${site}/${id}/${checked.digest}.${format === 'jpeg' ? 'jpg' : format}`,
      {}, expect.objectContaining({ cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal) }))
  })

it('denies bare image tags, stale tabs, cross-origin, demo, invalid inputs and blocked workspaces before any source read', async () => {
  expect((await GET(request({}), ctx)).status).toBe(401)
  for (const headers of [{ cookie: scope.cookie }, { ...scope, 'x-canvas-expected-actor': randomUUID() }, { ...scope, 'x-canvas-expected-site': randomUUID() },
    { ...scope, 'sec-fetch-site': 'cross-site' }, { ...scope, origin: 'https://elsewhere.test', host: 'workspace.test' },
    { ...scope, cookie: scope.cookie + '; market_fit_demo_site_id=demo' }]) expect((await GET(request(headers), ctx)).status).toBe(403)
  for (const query of ['?width=20000', '?path=/outside.png', '?url=https://outside.test/']) expect((await GET(request(scope, query), ctx)).status).toBe(400)
  expect((await GET(request(), { params: Promise.resolve({ assetId: '../invalid' }) })).status).toBe(400)
  rpc.mockReturnValueOnce(ok({ ...flags, editor: false })); expect((await GET(request(), ctx)).status).toBe(403)
  expect(source).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled()
})

it('does not download anything for an unverified, unknown, unavailable, active, unbounded or malformed source', async () => {
  const p = proof(png)
  for (const result of [ok(null), ok({ ...p, bytes: 8388609 }), ok({ ...p, mime: 'image/svg+xml' }), ok({ ...p, digest: '../other' }),
    ok({ ...p, object_version: '' }), ok({ ...p, object_id: null }), ok({ ...p, object_key: 'other-path' }),
    { data: p, error: { code: '42501', message: 'private error' } }]) {
    source.mockResolvedValueOnce(result)
    const res = await GET(request(), ctx)
    expect(res.ok).toBe(false); expect(await res.text()).not.toContain(p.digest)
  }
  expect(download).not.toHaveBeenCalled()
})

it('checks actual length and digest, cancels at the declared bound, and never decodes unsupported or mismatched bytes', async () => {
  const cancel = stream(Buffer.concat([png, Buffer.from('a')]), true)
  expect((await GET(request(), ctx)).status).toBe(404); expect(cancel).toHaveBeenCalledTimes(1)
  stream(png.subarray(0, -1)); expect((await GET(request(), ctx)).status).toBe(404)
  stream(png); source.mockResolvedValueOnce(ok({ ...proof(png), digest: 'f'.repeat(64) }))
  expect((await GET(request(), ctx)).status).toBe(404)
  for (const bytes of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>'), png.subarray(0, 21),
    await sharp({ create: { width: 4097, height: 4097, channels: 3, background: '#eee' } }).png().toBuffer(),
    await sharp({ create: { width: 16385, height: 1, channels: 3, background: '#eee' } }).png().toBuffer()]) {
    stream(bytes); source.mockResolvedValueOnce(ok(proof(bytes)))
    const res = await GET(request(), ctx); expect(res.status).toBe(404); expect(res.headers.get('content-type')).not.toBe('image/webp')
  }
  expect(source).toHaveBeenCalledTimes(7); expect(fetch).not.toHaveBeenCalled()
})

it.each(['access revoked', 'object replaced', 'generation changed', 'proof changed'])('rechecks after decoding and discards pixels on %s', async reason => {
  const p = proof(png)
  const changed = reason === 'access revoked' ? null : reason === 'object replaced' ? { ...p, object_id: randomUUID() }
    : reason === 'generation changed' ? { ...p, object_version: 'v2' } : { ...p, digest: '0'.repeat(64) }
  source.mockResolvedValueOnce(ok(p)).mockResolvedValueOnce(ok(changed))
  const response = await GET(request(), ctx)
  expect(response.status).toBe(404); expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(await response.json()).toEqual({ error: { code: 'not_found', message: 'Canvas resource unavailable.' } })
})