/** @jest-environment node */
import { createHash, randomUUID } from 'node:crypto'
import { GET } from '@/app/api/canvases/[canvasId]/versions/[version]/workspace-videos/[assetId]/route'
import { maxCanvasVideoBytes } from '@/lib/canvas/source-formats'
import { createClient } from '@/lib/supabase/server'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ isUserClientKey: () => true }))

const site = randomUUID(), actor = randomUUID(), canvasId = randomUUID(), assetId = randomUUID(), object = randomUUID()
const params: { canvasId: string; version: string; assetId: string } = { canvasId, version: '2', assetId }
const url = `https://workspace.test/api/canvases/${canvasId}/versions/2/workspace-videos/${assetId}`
const scope = { cookie: `mf_current_site_id=${site}`, 'x-canvas-expected-actor': actor, 'x-canvas-expected-site': site }
const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
// Container headers only: this endpoint verifies the signature, not codec support.
const mp4 = Buffer.from('000000146674797069736f6d000000006d703432000000086d646174', 'hex')
const webm = Buffer.from('1a45dfa3874282847765626d18538067ff18', 'hex')
const digest = sha(mp4)
function run(query = `?digest=${digest}`, headers: HeadersInit = scope, path = params) {
  return GET(new Request(url + query, { headers }), { params: Promise.resolve(path) })
}

const marker = (hash: string) => `data-workspace-video="${assetId}:${hash}"`
const clip = (hash: string) => `<div class="cv-layer cv-video" data-layer-id="clip" ${marker(hash)}></div>`
const stage = (inner: string) => `<!doctype html><html><body><main class="cv-stage" data-cv-runtime="1" data-width="640" data-height="360" data-duration-ms="5000">${inner}</main></body></html>`
const snapshot = (html: string) => ({ html, canvas_id: canvasId, version: 2, head_version: 5, title: 'Workspace clip',
  bytes: Buffer.byteLength(html), sha256: sha(html), archived_at: null, runtime_version: '1', width: 640, height: 360,
  duration_ms: 5000, permissions: { insert: false, update: false, delete: false } })
const source = (bytes: Buffer, mime = 'video/mp4') => ({ id: assetId, digest: sha(bytes), bytes: bytes.length,
  mime, object_id: object, object_version: 'generation-1' })
const ok = (data: unknown) => ({ data, error: null })
const flags = { editor: true, media: false, assistant: false }
const getUser = jest.fn(), rpc = jest.fn(), revision = jest.fn(), sources = jest.fn(), bucket = jest.fn(),
  download = jest.fn(), asStream = jest.fn()

function stream(bytes: Buffer, atEnd?: () => void, keepOpen = false) {
  const cancel = jest.fn()
  asStream.mockImplementation(() => {
    let sent = false
    return ok(new ReadableStream({ pull(controller) {
      if (!sent) { sent = true; controller.enqueue(bytes) }
      else if (!keepOpen) { atEnd?.(); controller.close() }
    }, cancel }))
  })
  return cancel
}
function arrange(bytes = mp4, mime = 'video/mp4') {
  revision.mockResolvedValue(ok(snapshot(stage(clip(sha(bytes))))))
  sources.mockResolvedValue(ok([source(bytes, mime)])); stream(bytes)
}
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser }, rpc, storage: { from: bucket } })
  getUser.mockResolvedValue({ data: { user: { id: actor, role: 'authenticated' } } })
  rpc.mockImplementation(name => {
    switch (name) {
      case 'read_canvas_features': return ok(flags)
      case 'canvas_snapshot': return revision()
      case 'canvas_workspace_videos': return { abortSignal: sources }
      default: throw Error('Unexpected RPC')
    }
  })
  bucket.mockReturnValue({ download }); download.mockReturnValue({ asStream }); arrange()
})

it.each([['mp4', mp4], ['webm', webm]] as const)('serves exactly the verified historical %s bytes to a scoped viewer', async (ext, bytes) => {
  const mime = `video/${ext}`, hash = sha(bytes)
  arrange(bytes, mime)
  const response = await run(`?digest=${hash}`)
  expect(response.status).toBe(200); expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes)
  expect(Object.fromEntries(response.headers)).toMatchObject({ 'content-type': mime, 'content-length': String(bytes.length),
    'content-disposition': 'inline', 'cache-control': 'private, no-store', 'cross-origin-resource-policy': 'same-origin',
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': expect.stringContaining('sandbox') })
  expect(response.headers.get('location')).toBeNull()
  const rev = ['canvas_snapshot', { p_site_id: site, p_canvas_id: canvasId, p_version: 2 }]
  const video = ['canvas_workspace_videos', { p_site_id: site, p_asset_ids: [assetId] }]
  expect(rpc.mock.calls).toEqual([['read_canvas_features', { p_site_id: site }], rev, video, rev, video])
  expect(createClient).toHaveBeenCalledWith(true); expect(getUser).toHaveBeenCalledTimes(1)
  expect(bucket.mock.calls).toEqual([['canvas-sources']]); expect(download.mock.calls).toEqual([
    [`${site}/${assetId}/${hash}.${ext}`, {}, expect.objectContaining({ redirect: 'error', cache: 'no-store', signal: expect.any(AbortSignal) })],
  ]); expect(fetch).not.toHaveBeenCalled()
})

it('requires a real session, both matching preconditions, same-origin access and Canvas permission', async () => {
  expect((await run(undefined, {})).status).toBe(401)
  getUser.mockResolvedValueOnce({ data: { user: null } }); expect((await run()).status).toBe(401)
  const deniedHeaders: HeadersInit[] = [{ cookie: scope.cookie, 'x-canvas-expected-site': site }, { cookie: scope.cookie, 'x-canvas-expected-actor': actor },
    { ...scope, 'x-canvas-expected-actor': randomUUID() }, { ...scope, 'x-canvas-expected-site': randomUUID() },
    { ...scope, cookie: `mf_current_site_id=${randomUUID()}` }, { ...scope, 'sec-fetch-site': 'cross-site' },
    { ...scope, origin: 'https://other.test', host: 'workspace.test' }]
  for (const headers of deniedHeaders) {
    expect((await run(undefined, headers)).status).toBe(403)
  }
  rpc.mockReturnValueOnce(ok({ ...flags, editor: false })); expect((await run()).status).toBe(403)
  expect(revision).not.toHaveBeenCalled(); expect(sources).not.toHaveBeenCalled(); expect(bucket).not.toHaveBeenCalled()
})

it('only accepts validated ids, a positive version and a single lowercase digest; no path, site or URL inputs', async () => {
  for (const query of ['', `?digest=${digest.toUpperCase()}`, `?digest=${digest}&digest=${digest}`, `?digest=${digest}&url=https://other.test`,
    `?digest=${digest}&site_id=${actor}`, `?digest=${digest}&path=private`]) expect((await run(query)).status).toBe(400)
  for (const override of [{ canvasId: 'bad' }, { version: '0' }, { assetId: '../other' }]) {
    expect((await run(undefined, scope, { ...params, ...override })).status).toBe(400)
  }
  expect(revision).not.toHaveBeenCalled(); expect(sources).not.toHaveBeenCalled(); expect(bucket).not.toHaveBeenCalled()
})

it('does not resolve sources without the exact visible revision and its managed root video reference', async () => {
  revision.mockResolvedValueOnce(ok({ error: { code: 'forbidden' } })); expect((await run()).status).toBe(403)
  revision.mockResolvedValueOnce(ok({ error: { code: 'not_found' } })); expect((await run()).status).toBe(404)
  for (const html of [stage(''), stage(`<!-- ${clip(digest)} -->`), stage(clip(digest).replace('cv-video', 'cv-box')),
    stage(`<div class="cv-layer cv-video" data-layer-id="clip"><video ${marker(digest)}></video></div>`),
    stage(clip('a'.repeat(64))), stage(clip(digest).replace(assetId, randomUUID())), clip(digest)]) {
    revision.mockResolvedValueOnce(ok(snapshot(html))); expect((await run()).status).toBe(404)
  }
  for (const scopeMismatch of [{ version: 5 }, { canvas_id: randomUUID() }]) {
    revision.mockResolvedValueOnce(ok({ ...snapshot(stage(clip(digest))), ...scopeMismatch })); expect((await run()).ok).toBe(false)
  }
  expect(sources).not.toHaveBeenCalled(); expect(bucket).not.toHaveBeenCalled()
})

it('refuses missing, ambiguous, malformed, oversized or mismatched proofs before Storage', async () => {
  const valid = source(mp4)
  for (const rows of [[], [valid, valid], [valid, { ...valid, id: randomUUID() }], [{ ...valid, id: randomUUID() }],
    [{ ...valid, digest: 'a'.repeat(64) }], [{ ...valid, bytes: maxCanvasVideoBytes + 1 }], [{ ...valid, mime: 'text/html' }],
    [{ ...valid, object_version: '' }], [{ ...valid, object_id: null }]]) {
    sources.mockResolvedValueOnce(ok(rows)); expect((await run()).ok).toBe(false)
  }
  sources.mockResolvedValueOnce({ data: [valid], error: { code: '42501' } }); expect((await run()).status).toBe(403)
  expect(bucket).not.toHaveBeenCalled()
})

it('bounds the actual stream, and checks its length, digest and container signature independently', async () => {
  const cancel = stream(Buffer.concat([mp4, Buffer.alloc(1)]), undefined, true)
  expect((await run()).status).toBe(404); expect(cancel).toHaveBeenCalledTimes(1)
  stream(mp4.subarray(0, -1)); expect((await run()).status).toBe(404)
  const changed = Buffer.from(mp4); changed[changed.length - 1] ^= 1
  stream(changed); expect((await run()).status).toBe(404)
  arrange(webm, 'video/mp4'); expect((await run(`?digest=${sha(webm)}`)).status).toBe(404)
  expect(revision).toHaveBeenCalledTimes(4); expect(fetch).not.toHaveBeenCalled()
})

it.each(['hidden revision', 'changed revision', 'source ACL', 'new object', 'new generation'])(
  'discards bytes when access or identity changes at EOF: %s', async reason => {
    const valid = source(mp4)
    stream(mp4, () => {
      if (reason === 'hidden revision') revision.mockResolvedValue(ok({ error: { code: 'not_found' } }))
      if (reason === 'changed revision') revision.mockResolvedValue(ok(snapshot(stage(''))))
      if (reason === 'source ACL') sources.mockResolvedValue(ok([]))
      if (reason === 'new object') sources.mockResolvedValue(ok([{ ...valid, object_id: randomUUID() }]))
      if (reason === 'new generation') sources.mockResolvedValue(ok([{ ...valid, object_version: 'generation-2' }]))
    })
    const response = await run()
    expect(download).toHaveBeenCalledTimes(1); expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toEqual({ error: { code: 'not_found', message: 'Canvas resource unavailable.' } })
  })