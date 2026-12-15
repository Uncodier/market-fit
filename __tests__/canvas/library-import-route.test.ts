/** @jest-environment node */
import { createHash, randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import type { LookupAddress, LookupAllOptions } from 'node:dns'
import { setImmediate as nextTurn } from 'node:timers/promises'
import sharp from 'sharp'
import { POST } from '@/app/api/canvases/library-assets/[assetId]/import/route'
import { createClient } from '@/lib/supabase/server'
import { sourceAttester, sourceAttesterConfigured } from '@/lib/canvas/media/attestation'
import { portraitClip } from './portrait-video-fixture'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('node:dns/promises', () => ({ lookup: jest.fn() }))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/canvas/media/attestation', () => ({ sourceAttester: jest.fn(), sourceAttesterConfigured: jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ isUserClientKey: () => true }))

const site = randomUUID(), actor = randomUUID(), source = randomUUID(), destination = randomUUID(), object = randomUUID()
const origin = 'https://workspace.test', route = `${origin}/api/canvases/library-assets/${source}/import`
const root = `https://db.makinari.com/storage/v1/object/public/generative_videos/${site}/`
const lookupAll = jest.mocked(lookup as (hostname: string, options: LookupAllOptions) => Promise<LookupAddress[]>)
const name = 'Workspace tour', url = root + 'footage.mp4', limit = 16 * 1024 * 1024
const headers = { cookie: `mf_current_site_id=${site}`, host: 'workspace.test', origin, 'idempotency-key': destination,
  'x-canvas-expected-actor': actor, 'x-canvas-expected-site': site }
function request(overrides: Record<string, string | null> = {}, query = '', body?: BodyInit, signal?: AbortSignal) {
  const h = new Headers(headers)
  for (const [key, value] of Object.entries(overrides)) { if (value === null) h.delete(key); else h.set(key, value) }
  return new Request(route + query, { method: 'POST', headers: h, body, signal })
}
const run = (req = request(), assetId: string = source) => POST(req, { params: Promise.resolve({ assetId }) })
const ok = (data: unknown) => ({ data, error: null })
// Compact signature-only fixtures have no display dimensions; intake never decodes footage.
function ftyp(major = 'isom', compatible = 'mp42') {
  return Buffer.concat([Buffer.from('0000001466747970', 'hex'), Buffer.from(major), Buffer.alloc(4), Buffer.from(compatible),
    Buffer.from('000000086d646174', 'hex')])
}
function ebml(doc = 'webm') {
  const header = Buffer.concat([Buffer.from('42868101', 'hex'), Buffer.from([0x42, 0x82, 0x80 + doc.length]),
    Buffer.from(doc), Buffer.from('42878104', 'hex')])
  return Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.from([0x80 + header.length]), header, Buffer.from('18538067ff1853', 'hex')])
}
const mp4 = ftyp(), webm = ebml()
const row = { id: source, name, site_id: site, is_public: true, file_path: url, file_type: 'video/mp4', file_size: mp4.length }
const getUser = jest.fn(), rpc = jest.fn(), catalog = jest.fn(), from = jest.fn(), select = jest.fn(), eq = jest.fn()
const abortSignal = jest.fn(), maybeSingle = jest.fn(), storage = jest.fn(), upload = jest.fn(), download = jest.fn(), asStream = jest.fn()
const workspace = jest.fn(), admit = jest.fn(), fetchObject = jest.mocked(fetch)
function currentVideo() {
  const args = admit.mock.calls.at(-1)![0]
  return { id: args.p_asset_id, mime: args.p_mime, digest: args.p_digest, bytes: args.p_size, object_id: object, object_version: 'v1' }
}
function response(bytes: Uint8Array = mp4, mime = 'video/mp4', headers: Record<string, string> = {}) {
  return new Response(new Uint8Array(bytes), { headers: { 'content-type': mime, ...headers } })
}
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(sourceAttesterConfigured).mockReturnValue(false)
  lookupAll.mockResolvedValue([{ address: '1.1.1.1', family: 4 }])
  getUser.mockResolvedValue({ data: { user: { id: actor, role: 'authenticated' } } })
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser }, rpc, from, storage: { from: storage } })
  rpc.mockImplementation((name, args) => {
    switch (name) {
      case 'read_canvas_features': return ok({ editor: true, assistant: false, media: false })
      case 'canvas_asset_catalog': return { abortSignal: catalog }
      case 'canvas_admit_library_import': return admit(args)
      case 'canvas_workspace_images': case 'canvas_workspace_videos': return { abortSignal: workspace }
      default: throw Error('Unexpected user RPC.')
    }
  })
  catalog.mockResolvedValue(ok({ items: [], next: null, can_upload: true }))
  const query = { select, eq, abortSignal, maybeSingle }
  for (const step of [from, select, eq, abortSignal]) step.mockReturnValue(query)
  maybeSingle.mockResolvedValue(ok(row))
  fetchObject.mockImplementation(async () => response())
  admit.mockImplementation(args => ok({ id: args.p_asset_id, name: args.p_name, mime: args.p_mime }))
  storage.mockReturnValue({ upload, download }); upload.mockResolvedValue({ error: null })
  download.mockReturnValue({ asStream }); asStream.mockImplementation(() => ok(response().body))
  workspace.mockImplementation(() => ok([currentVideo()]))
})

test.each([
  ['video/mp4', '.mp4', mp4, 'mp4'], ['video/mp4', '.m4v', mp4, 'mp4'], ['video/webm', '.webm', webm, 'webm'],
] as const)('imports a checked %s %s only after the actor rechecks its private generation', async (mime, suffix, bytes, ext) => {
  const url = root + 'original' + suffix
  maybeSingle.mockResolvedValue(ok({ ...row, file_path: url, file_type: 'video', file_size: null }))
  fetchObject.mockResolvedValue(response(bytes, mime)); asStream.mockResolvedValue(ok(response(bytes, mime).body))
  const gate = Promise.withResolvers<ReturnType<typeof ok>>(), finished = jest.fn((res: Response) => res)
  workspace.mockImplementationOnce(() => ok([currentVideo()])).mockReturnValueOnce(gate.promise)
  // Node's route adapter may represent a body-less POST as an empty stream.
  const pending = run(request({ 'content-length': '0' }, '', new Uint8Array())).then(finished)
  await nextTurn()
  const digest = createHash('sha256').update(bytes).digest('hex'), key = `${site}/${destination}/${digest}.${ext}`
  expect(rpc.mock.calls.map(([operation]) => operation)).toEqual(['read_canvas_features', 'canvas_asset_catalog',
    'canvas_admit_library_import', 'canvas_workspace_videos', 'canvas_workspace_videos'])
  expect(admit).toHaveBeenCalledWith(expect.objectContaining({p_site_id:site,p_source_id:source,p_asset_id:destination,p_digest:digest}))
  expect(rpc).toHaveBeenCalledWith('canvas_asset_catalog', { p_site_id: site, p_limit: 1 })
  expect(from.mock.calls).toEqual([['assets']]); expect(eq.mock.calls).toEqual([['site_id', site], ['is_public', true], ['id', source]])
  expect(catalog.mock.invocationCallOrder[0]).toBeLessThan(from.mock.invocationCallOrder[0])
  expect(lookup).toHaveBeenCalledWith('db.makinari.com', { all: true, verbatim: true })
  expect(fetchObject.mock.calls).toEqual([[url, { method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit',
    referrerPolicy: 'no-referrer', signal: expect.any(AbortSignal) }]])
  expect(storage.mock.calls).toEqual([['canvas-sources'], ['canvas-sources']]); expect(upload.mock.calls).toEqual([[key, bytes,
    { contentType: mime, upsert: false, cacheControl: '0' }]])
  expect(download).toHaveBeenCalledWith(key, {}, expect.objectContaining({ cache: 'no-store', redirect: 'error' }))
  expect(rpc).toHaveBeenLastCalledWith('canvas_workspace_videos', { p_site_id: site, p_asset_ids: [destination] })
  expect(sourceAttesterConfigured).not.toHaveBeenCalled(); expect(sourceAttester).not.toHaveBeenCalled()
  expect(finished).not.toHaveBeenCalled(); gate.resolve(ok([currentVideo()]))
  const result = await pending
  expect(result.status).toBe(201); expect(result.headers.get('cache-control')).toBe('private, no-store')
  expect(await result.json()).toEqual({ id: destination, sourceId:source, operationId:destination, name, mime, kind: 'video', workspaceVideoDigest: digest, videoSize: null })
})

test('derives portrait presentation dimensions from the imported original, not a public poster or library metadata', async () => {
  maybeSingle.mockResolvedValue(ok({ ...row, file_size: portraitClip.length, width: 1080, height: 1920 }))
  fetchObject.mockResolvedValue(response(portraitClip)); asStream.mockResolvedValue(ok(response(portraitClip).body))
  const res = await run()
  expect(res.status).toBe(201); expect(await res.json()).toMatchObject({ id:destination, videoSize:{width:48,height:80} })
})

test('requires a real actor/Canvas, matching tab headers and same-origin cookie write', async () => {
  expect((await run(request({ cookie: null }))).status).toBe(401)
  const invalidHeaders: Record<string, string>[] = [{ 'x-canvas-expected-site': randomUUID() }, { 'x-canvas-expected-actor': randomUUID() },
    { origin: 'https://foreign.test' }, { cookie: headers.cookie + '; market_fit_demo_site_id=demo' }]
  for (const override of invalidHeaders) {
    expect((await run(request(override))).status).toBe(403)
  }
  expect(rpc).not.toHaveBeenCalled()
  for (const key of ['x-canvas-expected-site', 'x-canvas-expected-actor']) expect((await run(request({ [key]: null }))).status).toBe(403)
  rpc.mockReturnValueOnce(ok({ editor: false, assistant: true, media: true }))
  expect((await run()).status).toBe(403)
  expect(catalog).not.toHaveBeenCalled(); expect(fetchObject).not.toHaveBeenCalled()
})

test.each([['png','image/png'],['jpeg','image/jpeg'],['webp','image/webp']] as const)('imports the original %s image with no attester and ignores the poster', async (format,mime) => {
  const bytes=await sharp({create:{width:50,height:30,channels:3,background:'red'}}).toFormat(format).toBuffer()
  const url=root.replace('generative_videos', 'generative_images')+`landscape.${format}`
  maybeSingle.mockResolvedValue(ok({...row,file_path:url,file_type:'image',file_size:null,thumbnail:root+'thumbnail.png'}))
  fetchObject.mockResolvedValue(response(bytes,mime));asStream.mockResolvedValue(ok(response(bytes,mime).body))
  const res=await run(), digest=createHash('sha256').update(bytes).digest('hex')
  expect(res.status).toBe(201); expect(await res.json()).toEqual({id:destination,sourceId:source,operationId:destination,name,kind:'image',mime,workspaceImageDigest:digest,imageSize:{width:50,height:30}})
  expect(fetchObject).toHaveBeenCalledTimes(1);expect(fetchObject).toHaveBeenCalledWith(url,expect.objectContaining({credentials:'omit',redirect:'error'}))
  expect(rpc).toHaveBeenLastCalledWith('canvas_workspace_images',{p_site_id:site,p_asset_ids:[destination]})
  expect(sourceAttester).not.toHaveBeenCalled(); expect(sourceAttesterConfigured).not.toHaveBeenCalled()
})

test('refuses corrupt, oversized or nonmatching raster originals before creating a private copy', async()=>{
  const mime='image/png', url=root+'photo.png'
  maybeSingle.mockResolvedValue(ok({...row,file_path:url,file_type:mime,file_size:null}))
  for (const [res,status] of [[response(new Uint8Array([137,80,78,71,13,10,26,10]),mime),422],
    [response(Buffer.from('<svg/>'),'image/svg+xml'),422],[response(new Uint8Array(8*1048576+1),mime),413]] as const) {
    fetchObject.mockResolvedValueOnce(res);expect((await run()).status).toBe(status)
  }
  expect(admit).not.toHaveBeenCalled();expect(storage).not.toHaveBeenCalled()
})

test('accepts only the source path UUID, distinct destination UUID and zero bytes', async () => {
  for (const result of [await run(request({ 'idempotency-key': null })), await run(request({ 'idempotency-key': 'bad' })),
    await run(request({ 'idempotency-key': source.toUpperCase() })), await run(request(), 'invalid'),
    await run(request({}, '?url=https://foreign.test')), await run(request({}, '?site_id=' + site)),
    await run(request({}, '', JSON.stringify({ url }))), await run(request({ 'content-length': '8' }))]) expect(result.status).toBe(400)
  expect(from).not.toHaveBeenCalled(); expect(fetchObject).not.toHaveBeenCalled(); expect(admit).not.toHaveBeenCalled()
})

test('checks both catalog select and upload permission before accessing any source', async () => {
  for (const result of [ok({ error: { code: 'forbidden' } }), ok({ can_upload: false }), { data: null, error: { code: '42501' } }]) {
    catalog.mockResolvedValueOnce(result); expect((await run()).status).toBe(403)
  }
  catalog.mockResolvedValueOnce(ok({ can_upload: 'true' })); expect((await run()).status).toBe(503)
  const req = request({}, '', 'not a permitted body')
  catalog.mockResolvedValueOnce(ok({ can_upload: false })); expect((await run(req)).status).toBe(403); expect(req.bodyUsed).toBe(false)
  expect(from).not.toHaveBeenCalled(); expect(lookup).not.toHaveBeenCalled(); expect(fetchObject).not.toHaveBeenCalled()
  expect(storage).not.toHaveBeenCalled()
})

test('requires the exact public row from the verified site and an independently eligible file path (not the poster)', async () => {
  for (const bad of [null, { ...row, is_public: null }, { ...row, is_public: false }, { ...row, id: destination }, { ...row, site_id: actor }]) {
    maybeSingle.mockResolvedValueOnce(ok(bad)); expect((await run()).status).toBe(404)
  }
  for (const override of [{ file_path: 'https://outside.test/trip.mp4', poster: url }, { file_path: root + 'x.mov' },
    { file_path: root + 'x.avif' }, { file_path: url + '?token=private' }, { file_type: 'video/webm' },
    { file_size: limit + 1 }, { file_size: 0 }]) {
    maybeSingle.mockResolvedValueOnce(ok({ ...row, ...override })); expect((await run()).status).toBe(422)
  }
  expect(lookup).not.toHaveBeenCalled(); expect(fetchObject).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled()
})

test('stops on non-public DNS, fetch failure or cancellation with no private write', async () => {
  lookupAll.mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }])
  expect((await run()).status).toBe(503); expect(fetchObject).not.toHaveBeenCalled()
  fetchObject.mockRejectedValueOnce(new Error('Sensitive upstream detail'))
  const result = await run(); expect(result.status).toBe(503); expect(await result.text()).not.toContain('Sensitive')
  expect((await run(request({}, '', undefined, AbortSignal.abort()))).status).toBe(503)
  expect(fetchObject).toHaveBeenCalledTimes(1); expect(admit).not.toHaveBeenCalled()
})

test('never follows a redirect, imports partial responses, or accepts a mismatched response type/length', async () => {
  for (const res of [Response.redirect('https://outside.test/next'), new Response(mp4, { status: 206 }),
    response(mp4, 'video/webm'), response(mp4, 'application/octet-stream'), response(mp4, 'video/mp4', { 'content-range': 'bytes 0-27/99' }),
    response(mp4, 'video/mp4', { 'content-length': String(mp4.length + 1) }), response(mp4, 'video/mp4', { 'content-length': 'bad' })]) {
    fetchObject.mockResolvedValueOnce(res); expect((await run()).status).toBe(422)
  }
  expect(fetchObject).toHaveBeenCalledTimes(7); expect(admit).not.toHaveBeenCalled()
})

test.each([
  ['empty file', Buffer.alloc(0), 'mp4'], ['non-video', Buffer.from('<html>'), 'mp4'],
  ['other container', webm, 'mp4'], ['MP4 with WebM metadata', mp4, 'webm'],
  ['generic ftyp only', Buffer.from('....ftyp????'), 'mp4'], ['unknown major brand', ftyp('fake'), 'mp4'],
  ['QuickTime', ftyp('qt  '), 'mp4'], ['AVIF', ftyp('avif'), 'mp4'], ['MP4 major with AVIF brand', ftyp('isom', 'avif'), 'mp4'],
  ['truncated ftyp box', mp4.subarray(0, 16), 'mp4'], ['bare EBML magic', webm.subarray(0, 4), 'webm'],
  ['Matroska', ebml('matroska'), 'webm'], ['WebM substring in the wrong element', Buffer.from(webm.toString('hex').replace('4282', '4283'), 'hex'), 'webm'],
] as const)('rejects %s before private admission', async (_reason, bytes, ext) => {
  const mime = `video/${ext}`
  maybeSingle.mockResolvedValue(ok({ ...row, file_type: mime, file_path: root + 'clip.' + ext, file_size: null }))
  fetchObject.mockResolvedValue(response(bytes, mime))
  expect((await run()).status).toBe(422); expect(admit).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled()
})

test('enforces the stream ceiling even with unknown size and no Content-Length; cancels before storage', async () => {
  maybeSingle.mockResolvedValue(ok({ ...row, file_size: null }))
  const tooLarge = (advertise: boolean) => {
    const cancel = jest.fn(), chunk = new Uint8Array(1024 * 1024)
    const body = new ReadableStream({ start(c) { if (!advertise) for (let i = 0; i < 17; i++) c.enqueue(chunk) }, cancel })
    fetchObject.mockResolvedValueOnce(new Response(body, { headers: { 'content-type': 'video/mp4',
      ...(advertise && { 'content-length': String(limit + 1) }) } }))
    return cancel
  }
  for (const advertise of [true, false]) {
    const cancel = tooLarge(advertise); expect((await run()).status).toBe(413); expect(cancel).toHaveBeenCalledTimes(1)
  }
  // A clipped public object is not the observed catalog file, even when its header still looks valid.
  maybeSingle.mockResolvedValue(ok({ ...row, file_size: mp4.length + 1 }))
  expect((await run()).status).toBe(422); expect(admit).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled()
})

test('refuses destination collisions, mismatched private bytes, lost generation and revoked access', async () => {
  admit.mockReturnValueOnce(ok({ error: { code: 'asset_unavailable' } }))
  expect((await run()).status).toBe(422); expect(upload).not.toHaveBeenCalled()
  asStream.mockResolvedValueOnce(ok(response(ftyp('qt  ')).body))
  expect((await run()).status).toBe(503); expect(workspace).toHaveBeenCalledTimes(1)
  workspace.mockImplementationOnce(() => ok([currentVideo()])).mockResolvedValueOnce(ok([]))
  expect((await run()).status).toBe(503)
  workspace.mockImplementationOnce(() => ok([currentVideo()])).mockResolvedValueOnce({ data: null, error: { code: '42501' } })
  expect((await run()).status).toBe(403); expect(sourceAttester).not.toHaveBeenCalled()
})

test.each([true,false])('a later operation reuses the canonical private ID, including unfinished transfers (uploaded=%s)',async complete=>{
  const previous=randomUUID(),digest=createHash('sha256').update(mp4).digest('hex')
  admit.mockReturnValue(ok({id:previous,name,mime:'video/mp4'}))
  const metadata={id:previous,digest,mime:'video/mp4',bytes:mp4.length,object_id:object,object_version:'g1'}
  workspace.mockResolvedValueOnce(ok(complete?[metadata]:[])).mockResolvedValue(ok([metadata]))
  const res=await run()
  expect(res.status).toBe(201);expect(await res.json()).toMatchObject({id:previous,sourceId:source,operationId:destination,workspaceVideoDigest:digest})
  expect(upload).toHaveBeenCalledTimes(complete?0:1)
  if(!complete)expect(upload).toHaveBeenCalledWith(`${site}/${previous}/${digest}.mp4`,mp4,expect.objectContaining({upsert:false}))
  expect(download).toHaveBeenCalledWith(`${site}/${previous}/${digest}.mp4`,{},expect.anything())
  expect(rpc.mock.calls.filter(([op])=>op==='canvas_workspace_videos').every(([,args])=>args.p_asset_ids[0]===previous)).toBe(true)
})

test.each([source,'invalid'])('never treats an original or malformed admission ID as a private destination',async id=>{
  admit.mockReturnValue(ok({id,name,mime:'video/mp4'}))
  expect((await run()).status).toBe(422);expect(storage).not.toHaveBeenCalled()
})