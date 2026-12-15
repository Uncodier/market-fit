/** @jest-environment node */
import { createHash, randomUUID } from 'node:crypto'
import { POST } from '@/app/api/canvases/library-assets/route'
import { createClient } from '@/lib/supabase/server'
import { sourceAttester, sourceAttesterConfigured } from '@/lib/canvas/media/attestation'
import { maxCanvasVideoBytes } from '@/lib/canvas/source-formats'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/canvas/media/attestation', () => ({ sourceAttester: jest.fn(), sourceAttesterConfigured: jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ isUserClientKey: () => true }))

const site = randomUUID(), actor = randomUUID(), id = randomUUID(), object = randomUUID()
const origin = 'https://workspace.test', name = 'My clip', url = origin + '/api/canvases/library-assets'
const mp4 = Buffer.from('000000146674797069736f6d000000006d703432000000086d646174', 'hex')
const webm = Buffer.from('1a45dfa3874282847765626d18538067ff80', 'hex')
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const proof = { id, bytes: mp4.length, digest: hash(mp4), mime: 'video/mp4', object_id: object, object_version: 'v1' }
function request(bytes: Uint8Array = mp4, mime = 'video/mp4', headers: Record<string, string> = {}) {
  return new Request(url, { method: 'POST', body: new Uint8Array(bytes), headers: {
    origin, host: 'workspace.test', cookie: `mf_current_site_id=${site}`, 'x-canvas-expected-site': site, 'x-canvas-expected-actor': actor,
    'idempotency-key': id, 'x-canvas-filename': name, 'content-type': mime, ...headers,
  } })
}
const ok = (data: unknown) => ({ data, error: null })
const rpc = jest.fn(), permit = jest.fn(), admit = jest.fn(), lookup = jest.fn(), from = jest.fn()
const download = jest.fn(), asStream = jest.fn(), upload = jest.fn()
function stored(bytes: Uint8Array) { asStream.mockImplementation(() => ok(new Response(new Uint8Array(bytes)).body)) }
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(sourceAttesterConfigured).mockReturnValue(false)
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser: async () => ok({ user: { id: actor, role: 'authenticated' } }) },
    storage: { from }, rpc })
  rpc.mockImplementation((method, args) => {
    switch (method) {
      case 'read_canvas_features': return ok({ editor: true, assistant: false, media: false })
      case 'canvas_source_library': return permit()
      case 'canvas_admit_source': return admit(args)
      case 'canvas_workspace_videos': return { abortSignal: lookup }
      default: throw new Error('Unexpected user RPC')
    }
  })
  permit.mockReturnValue(ok({ can_upload: true })); admit.mockImplementation(args => ok({ id, name, mime: args.p_mime }))
  from.mockReturnValue({ upload, download }); upload.mockResolvedValue({ error: null }); download.mockReturnValue({ asStream }); stored(mp4)
  lookup.mockReturnValue(ok([proof]))
})

it.each([
  ['video/mp4', mp4, 'video/mp4', 'mp4'], ['video/webm', webm, 'video/webm', 'webm'],
  ['application/octet-stream', webm, 'video/webm', 'webm'],
] as const)('stores a private %s under the actor without an attester (including non-overwrite replay)', async (hint, bytes, mime, ext) => {
  const digest = hash(bytes), key = `${site}/${id}/${digest}.${ext}`
  stored(bytes); lookup.mockReturnValue(ok([{ ...proof, bytes: bytes.length, digest, mime }]))
  for (const error of [null, { status: 409 }]) {
    upload.mockResolvedValueOnce({ error })
    const res = await POST(request(bytes, hint))
    expect(res.status).toBe(201); expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.json()).toEqual({ id, name, mime, kind: 'video', workspaceVideoDigest: digest, videoSize: null })
  }
  const operations = ['read_canvas_features', 'canvas_source_library', 'canvas_admit_source', 'canvas_workspace_videos', 'canvas_workspace_videos']
  expect(rpc.mock.calls.map(([op]) => op)).toEqual([...operations, ...operations])
  expect(rpc).toHaveBeenCalledWith('canvas_workspace_videos', { p_site_id: site, p_asset_ids: [id] })
  expect(admit).toHaveBeenCalledWith({ p_site_id: site, p_asset_id: id, p_size: bytes.length, p_name: name, p_mime: mime, p_ext: ext, p_digest: digest })
  expect(upload).toHaveBeenCalledWith(key, bytes, { contentType: mime, upsert: false, cacheControl: '0' })
  expect(download).toHaveBeenCalledWith(key, {}, expect.objectContaining({ redirect: 'error', cache: 'no-store' }))
  expect(from.mock.calls.every(([bucket]) => bucket === 'canvas-sources')).toBe(true)
  expect(lookup.mock.invocationCallOrder[0]).toBeLessThan(asStream.mock.invocationCallOrder[0])
  expect(lookup.mock.invocationCallOrder[1]).toBeGreaterThan(asStream.mock.invocationCallOrder[0])
  expect(sourceAttester).not.toHaveBeenCalled()
})

it('still uses workspace video intake when the legacy attester is configured', async () => {
  jest.mocked(sourceAttesterConfigured).mockReturnValue(true)
  expect((await POST(request())).status).toBe(201)
  expect(sourceAttester).not.toHaveBeenCalled(); expect(lookup).toHaveBeenCalledTimes(2)
})

const timedOut = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }

it.each(['before', 'after'])('recovers a confirmation timeout %s readback without replaying admission, upload or download', async stage => {
  if (stage === 'after') lookup.mockReturnValueOnce(ok([proof]))
  lookup.mockReturnValueOnce(timedOut)
  const response = await POST(request())
  expect(response.status).toBe(201)
  expect(await response.json()).toMatchObject({ id, workspaceVideoDigest: proof.digest })
  expect(lookup).toHaveBeenCalledTimes(3)
  expect(new Set(lookup.mock.calls.map(([signal]) => signal)).size).toBe(1)
  expect(admit).toHaveBeenCalledTimes(1); expect(upload).toHaveBeenCalledTimes(1); expect(download).toHaveBeenCalledTimes(1)
})

it('stops after a second timeout and never retries a permission error', async () => {
  lookup.mockReturnValue(timedOut)
  expect((await POST(request())).status).toBe(503); expect(lookup).toHaveBeenCalledTimes(2)
  lookup.mockClear().mockReturnValue({ data:null, error:{ code:'42501' } })
  expect((await POST(request())).status).toBe(403); expect(lookup).toHaveBeenCalledTimes(1)
  expect(download).not.toHaveBeenCalled()
})

it('does not confirm a replacement generation returned by the retried final read', async () => {
  lookup.mockReturnValueOnce(ok([proof])).mockReturnValueOnce(timedOut).mockReturnValueOnce(ok([{ ...proof, object_version: 'v2' }]))
  expect((await POST(request())).status).toBe(503); expect(lookup).toHaveBeenCalledTimes(3)
  expect(upload).toHaveBeenCalledTimes(1); expect(download).toHaveBeenCalledTimes(1)
})

it('does not retry a timed-out lookup after the upload request is cancelled', async () => {
  const controller = new AbortController()
  lookup.mockImplementationOnce(() => { controller.abort(); return timedOut })
  expect((await POST(new Request(request(), { signal:controller.signal }))).status).toBe(503)
  expect(lookup).toHaveBeenCalledTimes(1); expect(download).not.toHaveBeenCalled()
})

it('requires scoped insert permission before reading any bytes; never reconciles a denied admission or an upload permission error', async () => {
  const req = request(); permit.mockReturnValueOnce(ok({ can_upload: false }))
  expect((await POST(req)).status).toBe(403); expect(req.bodyUsed).toBe(false); expect(admit).not.toHaveBeenCalled()
  admit.mockReturnValueOnce(ok({ error: { code: 'asset_unavailable' } }))
  expect((await POST(request())).status).toBe(422); expect(upload).not.toHaveBeenCalled()
  upload.mockResolvedValueOnce({ error: { status: 400, statusCode: '403' } })
  expect((await POST(request())).status).toBe(403); expect(lookup).not.toHaveBeenCalled()
})

it('rejects malformed video or generic non-video without attester, with no private write', async () => {
  for (const bytes of [Buffer.from('<html>'), Buffer.from('xxxxftypxxxx'), Buffer.from('1a45dfa3', 'hex')]) {
    expect((await POST(request(bytes))).status).toBe(422)
  }
  expect((await POST(request(Buffer.from('<html>'), 'application/octet-stream'))).status).toBe(503)
  expect((await POST(request(mp4, 'video/mp4', { 'content-length': String(mp4.length + 1) }))).status).toBe(400)
  expect(admit).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled()
})

it.each(['video/mp4', 'application/octet-stream'])('limits no-attester %s requests themselves, before any admission', async mime => {
  const advertised = request(mp4, mime, { 'content-length': String(maxCanvasVideoBytes + 1) })
  expect((await POST(advertised)).status).toBe(413); expect(advertised.bodyUsed).toBe(false)
  const chunk = new Uint8Array(1024 * 1024); let chunks = 0
  const cancel = jest.fn(), body = new ReadableStream({ pull(c) { chunks++; c.enqueue(chunk) }, cancel })
  const req = new Request(url, { method: 'POST', headers: request(mp4, mime).headers, body, duplex: 'half' } as RequestInit)
  expect((await POST(req)).status).toBe(413); expect(chunks).toBeLessThan(20); expect(cancel).toHaveBeenCalledTimes(1)
  expect(admit).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled()
})

it.each([
  ['missing', []], ['another asset', [{ ...proof, id: randomUUID() }]], ['two generations', [proof, proof]],
  ['blank generation', [{ ...proof, object_version: ' ' }]], ['bad digest', [{ ...proof, digest: 'f'.repeat(63) }]],
  ['mismatched digest', [{ ...proof, digest: 'b'.repeat(64) }]], ['changed mime', [{ ...proof, mime: 'video/webm' }]],
  ['mismatched size', [{ ...proof, bytes: 50 }]], ['oversize', [{ ...proof, bytes: maxCanvasVideoBytes + 1 }]],
])('does not download when the actor lookup is %s', async (_case, rows) => {
  lookup.mockReturnValueOnce(ok(rows))
  expect((await POST(request())).status).toBe(503); expect(download).not.toHaveBeenCalled(); expect(sourceAttester).not.toHaveBeenCalled()
})

it.each([{ object_version: 'v2' }, { object_id: randomUUID() }, { digest: 'b'.repeat(64) }, { mime: 'video/webm' }, { bytes: 50 }])(
  'refuses completion after a changed private object %j', async change => {
    lookup.mockReturnValueOnce(ok([proof])).mockReturnValueOnce(ok([{ ...proof, ...change }]))
    expect((await POST(request())).status).toBe(503); expect(lookup).toHaveBeenCalledTimes(2)
  })

it('bounds the private readback by admitted length and rejects even equal-length, signature-valid mismatched bytes', async () => {
  const cancel = jest.fn(), tooLong = new Uint8Array(proof.bytes + 1)
  asStream.mockResolvedValueOnce(ok(new ReadableStream({ start(c) { c.enqueue(tooLong) }, cancel })))
  expect((await POST(request())).status).toBe(503); expect(cancel).toHaveBeenCalledTimes(1)
  stored(mp4.subarray(0, -1)); expect((await POST(request())).status).toBe(503)
  const changed = Buffer.from(mp4); changed[changed.length - 1] ^= 1; stored(changed)
  expect((await POST(request())).status).toBe(503)
  expect(lookup).toHaveBeenCalledTimes(3); expect(sourceAttester).not.toHaveBeenCalled()
})