/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { GET } from '@/app/api/canvases/library-assets/route'
import { createClient } from '@/lib/supabase/server'
import { sourceAttesterConfigured } from '@/lib/canvas/media/attestation'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/canvas/media/attestation', () => ({ sourceAttesterConfigured: jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ isUserClientKey: () => true }))

const site = randomUUID(), actor = randomUUID(), cursor = randomUUID()
const root = 'https://workspace.test/api/canvases/library-assets'
const publicRoot = 'https://db.makinari.com/storage/v1/object/public/assets/assets/'
const stored = (type: string, insertable = false, publicMedia = false) => ({ id: randomUUID(), name: 'Catalog item', file_type: type,
  file_size: 17, insertable, public_media: publicMedia })
const image = stored('image/png', true), staged = stored('image/png'), svg = stored('image/svg+xml', true)
const large = { ...image, id: randomUUID(), file_size: 8388609 }, font = stored('font/woff2', true)
const photo = stored('image/avif', false, true), poster = stored('video/mp4', false, true), movie = stored('video/quicktime', false, true)
const scope = { cookie: `mf_current_site_id=${site}`, 'x-canvas-expected-site': site, 'x-canvas-expected-actor': actor }
const request = (query = '', headers: HeadersInit = scope) => new Request(root + query, { headers })
const ok = (data: unknown) => ({ data, error: null })
const auth = jest.fn(), rpc = jest.fn(), catalog = jest.fn(), videos = jest.fn(), from = jest.fn(), storage = jest.fn()
const images = jest.fn(), imageDigest = 'e'.repeat(64)
const workspaceImage = (a: typeof image) => ({ id:a.id, digest:imageDigest, bytes:a.file_size, mime:a.file_type, object_id:randomUUID(), object_version:'v1' })
const publicRows = { select: jest.fn(), eq: jest.fn(), in: jest.fn(), limit: jest.fn(), abortSignal: jest.fn() }
const candidate = (a: typeof photo, tail: string, extra = {}) => ({ id: a.id, file_type: a.file_type, is_public: true, site_id: site,
  file_path: publicRoot + tail, file_size: a.file_size, ...extra })
const dto = (a: typeof photo, kind: string, preview: unknown) => ({ id: a.id, name: a.name, mime: a.file_type, insertable: a.insertable, kind, preview })
const attestedImage = { ...dto(image, 'image', { type: 'private' }), workspaceImageDigest:imageDigest }

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(sourceAttesterConfigured).mockReturnValue(true)
  images.mockResolvedValue(ok([workspaceImage(image)]))
  auth.mockResolvedValue({ data: { user: { id: actor, role: 'authenticated' } } })
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser: auth }, rpc, from, storage: { from: storage } })
  rpc.mockImplementation(name => {
    if (name === 'read_canvas_features') return ok({ editor: true, assistant: false, media: false })
    if (name === 'canvas_asset_catalog') return { abortSignal: catalog }
    if (name === 'canvas_workspace_videos') return { abortSignal: videos }
    if (name === 'canvas_workspace_images') return { abortSignal: images }
    throw new Error('Unexpected RPC')
  })
  from.mockReturnValue(publicRows)
  for (const step of [publicRows.select, publicRows.eq, publicRows.in, publicRows.limit]) step.mockReturnValue(publicRows)
})

it('keeps legacy verified sources insertable and unready non-video rows inert', async () => {
  const items = [image, staged, large, svg, font, photo, poster, movie]
  catalog.mockResolvedValue(ok({ items, next: cursor, can_upload: true, private_path: 'secret' }))
  publicRows.abortSignal.mockResolvedValue(ok([
    candidate(photo, 'orchard.avif'), candidate(poster, 'tour.mp4', { thumbnail: 'https://not-permitted.test/preview.png', cover: publicRoot + 'poster.png' }),
    candidate(movie, 'footage.mov'), candidate(staged, 'never.png'),
  ]))
  const response = await GET(request(`?query=%20mid%25%20&after=${cursor}`))
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(await response.json()).toEqual({ items: [attestedImage, dto(staged, 'image', null),
    dto(large, 'image', null), dto(svg, 'svg', null), dto(font, 'font', null), dto(photo, 'image', { type: 'image', url: publicRoot + 'orchard.avif' }),
    { ...dto(poster, 'video', { type: 'image', url: publicRoot + 'poster.png' }), importable: true }, dto(movie, 'video', { type: 'video', url: publicRoot + 'footage.mov' })],
    next: cursor, can_upload: true })
  expect(rpc.mock.calls).toEqual([['read_canvas_features', { p_site_id: site }],
    ['canvas_asset_catalog', { p_site_id: site, p_query: 'mid%', p_after: cursor, p_limit: 24 }],
    ['canvas_workspace_images', { p_site_id:site, p_asset_ids:[image.id,staged.id] }]])
  expect(from.mock.calls).toEqual([['assets']]); expect(publicRows.eq.mock.calls).toEqual([['site_id', site], ['is_public', true]])
  expect(publicRows.in).toHaveBeenCalledWith('id', [photo.id, poster.id, movie.id]); expect(publicRows.limit).toHaveBeenCalledWith(3)
  expect(storage).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('never emits a private, signed, external or inert-looking traversal URL, even on a public catalog row', async () => {
  const bad = [
    'https://db.makinari.com/storage/v1/object/sign/assets/assets/clip.png?token=private', publicRoot + 'clip.png?token=private',
    publicRoot + 'art.svg', publicRoot + '%2e%2e/private.png', publicRoot + '%252fhidden.png',
    'https://db.makinari.com/storage/v1/object/public/canvas-sources/hidden.png', 'https://outside.test/storage/v1/object/public/assets/public.png',
    '/api/canvases/library-assets/elsewhere/thumbnail', 'data:image/png;base64,x', publicRoot + 'clip.png#private',
  ]
  const items = bad.map(() => stored('image/png', false, true))
  items.push(stored('image/png', false, true), stored('image/png', false, true))
  catalog.mockResolvedValue(ok({ items, next: null, can_upload: false }))
  publicRows.abortSignal.mockResolvedValue(ok(items.map((a, i) => candidate(a, 'legitimate.png', i < bad.length
    ? { file_path: bad[i], thumbnail: bad[i], cover: bad[i], poster: bad[i] }
    : i === bad.length ? { site_id: randomUUID() } : { is_public: false }))))
  const response = await GET(request())
  expect(await response.json()).toEqual({ items: items.map(a => dto(a, 'image', null)), next: null, can_upload: false, upload_block: 'permission_denied' })
  expect(storage).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('does not query private locators or require media, upload or assistant rollout to browse', async () => {
  jest.mocked(sourceAttesterConfigured).mockReturnValue(false)
  catalog.mockResolvedValue(ok({ items: [image, staged], next: null, can_upload: true }))
  expect(await (await GET(request())).json()).toEqual({ items: [attestedImage, dto(staged, 'image', null)], next: null, can_upload: true, workspace_media_only: true })
  expect(from).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled()
})

it('bases importability on the current scoped file, never on a poster, another asset or the catalog page alone', async () => {
  const items = Array.from({ length: 8 }, () => stored('video', false, true))
  const cover = publicRoot + 'cover.png', preview = { type: 'image', url: cover }
  catalog.mockResolvedValue(ok({ items, next: null, can_upload: true }))
  publicRows.abortSignal.mockResolvedValue(ok([
    candidate(items[0], 'clip.webm', { file_size: null, poster: cover }),
    candidate(items[1], 'clip.webm', { file_size: 16777217, thumbnail: cover }),
    candidate(items[2], 'clip.webm', { file_path: 'https://outside.test/clip.webm', poster: cover }),
    candidate(items[3], 'cover.png', { thumbnail: publicRoot + 'clip.webm' }),
    candidate(items[4], 'clip.webm', { site_id: randomUUID() }), candidate(items[5], 'clip.webm', { is_public: false }),
    candidate(items[6], 'clip.webm', { file_type: 'video/webm' }), candidate(items[7], 'clip.webm', { id: randomUUID() }),
  ]))
  const response = await GET(request())
  expect(await response.json()).toEqual({ items: items.map((a, i) => ({ ...dto(a, 'video', i < 3 ? preview : null),
    ...(i === 0 && { importable: true }) })), next: null, can_upload: true })
  expect(storage).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('offers public PNG/JPEG/WebP originals without an attester, and does not infer importability from a visible image poster', async()=>{
  const items=['image','image/jpeg','image/webp','image/png','image/png','image/png'].map(type=>stored(type,false,true))
  const cover=publicRoot+'poster.png', preview={type:'image',url:cover}
  publicRows.abortSignal.mockResolvedValue(ok([
    candidate(items[0],'still.png',{thumbnail:cover}),candidate(items[1],'still.jpg',{thumbnail:cover}),candidate(items[2],'still.webp',{thumbnail:cover}),
    candidate(items[3],'unsupported.gif',{thumbnail:cover}),candidate(items[4],'oversize.png',{thumbnail:cover,file_size:8388609}),
    candidate(items[5],'photo.png',{thumbnail:cover,file_path:'https://outside.test/photo.png'}),
  ]))
  jest.mocked(sourceAttesterConfigured).mockReturnValue(false)
  for(const can_upload of [true,false]){
    catalog.mockResolvedValueOnce(ok({items,next:null,can_upload}))
    expect(await (await GET(request())).json()).toEqual({next:null,can_upload,workspace_media_only:true,...(!can_upload&&{upload_block:'permission_denied'}),
      items:items.map((a,i)=>({...dto(a,'image',preview),...(can_upload&&i<3&&{importable:true})}))})
  }
  expect(images).not.toHaveBeenCalled();expect(storage).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled()
})

it('lists a checked ordinary copy as ready without granting it a thumbnail; missing or changed copies stay unavailable', async()=>{
  const copy=stored('image/png'), stale=stored('image/webp',true), changed=stored('image/jpeg',true), missing=stored('image/png',true)
  const items=[copy,stale,changed,missing]
  catalog.mockResolvedValue(ok({items,next:null,can_upload:false}))
  images.mockResolvedValue(ok([workspaceImage(copy),{...workspaceImage(stale),bytes:12},{...workspaceImage(changed),mime:'image/png'}]))
  expect((await (await GET(request())).json()).items).toEqual([{...dto(copy,'image',null),insertable:true,workspaceImageDigest:imageDigest},
    ...[stale,changed,missing].map(a=>({...dto(a,'image',null),insertable:false}))])
  expect(storage).not.toHaveBeenCalled();expect(from).not.toHaveBeenCalled()
})

it('lists one tile per original with its own poster but uses only a readable private image or video for insertion', async()=>{
  const clip = stored('video', false, true), photo = stored('image', false, true), sameName = {...photo, id:randomUUID()}
  const imageCopy = stored('image/png'), videoCopy = stored('video/mp4'), poster = publicRoot+'poster.png'
  catalog.mockResolvedValue(ok({items:[{...clip,import_copy_id:videoCopy.id},{...photo,import_copy_id:imageCopy.id},sameName],next:cursor,can_upload:false}))
  publicRows.abortSignal.mockResolvedValue(ok([candidate(clip,'footage.mp4',{poster}),candidate(photo,'a.png'),candidate(sameName,'b.png')]))
  videos.mockResolvedValue(ok([workspaceImage(videoCopy)]));images.mockResolvedValue(ok([workspaceImage(imageCopy)]))
  const result=await (await GET(request())).json()
  expect(result.next).toBe(cursor);expect(result.items).toEqual([
    {...dto(videoCopy,'video',{type:'image',url:poster}),sourceId:clip.id,insertable:true,workspaceVideoDigest:imageDigest},
    {...dto(imageCopy,'image',{type:'image',url:publicRoot+'a.png'}),sourceId:photo.id,insertable:true,workspaceImageDigest:imageDigest},
    dto(sameName,'image',{type:'image',url:publicRoot+'b.png'}),
  ])
  expect(storage).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled()

  videos.mockResolvedValue(ok([]));images.mockResolvedValue(ok([{...workspaceImage(imageCopy),bytes:imageCopy.file_size+1}]))
  const unavailable=await (await GET(request())).json()
  expect(unavailable.items.map((a:{id:string;insertable:boolean})=>[a.id,a.insertable])).toEqual([[clip.id,false],[photo.id,false],[sameName.id,false]])
  expect(JSON.stringify(unavailable)).not.toContain(imageCopy.id);expect(JSON.stringify(unavailable)).not.toContain(videoCopy.id)
})

it.each([[true, false], [false, false], [false, true]])('uses only actor permission for imports (configured=%s, permission=%s)', async (configured, permitted) => {
  jest.mocked(sourceAttesterConfigured).mockReturnValue(configured)
  catalog.mockResolvedValue(ok({ items: [poster], next: null, can_upload: permitted }))
  publicRows.abortSignal.mockResolvedValue(ok([candidate(poster, 'clip.mp4')]))
  expect(await (await GET(request())).json()).toEqual({ items: [{ ...dto(poster, 'video', { type: 'video', url: publicRoot + 'clip.mp4' }),
    ...(permitted && { importable: true }) }], next: null, can_upload: permitted, ...(!permitted && { upload_block: 'permission_denied' }),
    ...(!configured && { workspace_media_only: true }) })
  expect(storage).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('uses live workspace object metadata for each bounded private video on the page, including previous verified copies', async () => {
  const copy = stored('video/webm'), legacy = stored('video/mp4', true), missing = stored('video/mp4', true)
  const stale = stored('video/mp4'), changed = stored('video/webm'), oversized = { ...stored('video/mp4', true), file_size: 16777217 }
  const privateVideos = [copy, legacy, missing, stale, changed], digest = 'a'.repeat(64)
  const items = [...privateVideos, oversized, image, staged]
  catalog.mockResolvedValue(ok({ items, next: null, can_upload: false }))
  videos.mockResolvedValue(ok([copy, legacy, stale, changed].map(a => ({ id: a.id, digest, bytes: a.file_size + Number(a === stale),
    mime: a === changed ? 'video/mp4' : a.file_type, object_id: randomUUID(), object_version: 'live-v1' }))))
  const response = await GET(request())
  expect(rpc).toHaveBeenCalledWith('canvas_workspace_videos', { p_site_id: site, p_asset_ids: privateVideos.map(a => a.id) })
  expect(await response.json()).toEqual({ items: [
    ...[copy, legacy].map(a => ({ ...dto(a, 'video', null), insertable: true, workspaceVideoDigest: digest })),
    ...[missing, stale, changed, oversized].map(a => ({ ...dto(a, 'video', null), insertable: false })),
    attestedImage, dto(staged, 'image', null),
  ], next: null, can_upload: false, upload_block: 'permission_denied' })
  expect(storage).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('stops at auth, demo/context mismatches, invalid parameters, feature/access denial or unavailable SQL', async () => {
  expect((await GET(request('', {}))).status).toBe(401)
  for (const overwrite of [{ 'x-canvas-expected-actor': randomUUID() }, { 'x-canvas-expected-site': randomUUID() },
    { cookie: scope.cookie + '; market_fit_demo_site_id=demo' }]) expect((await GET(request('', { ...scope, ...overwrite }))).status).toBe(403)
  expect(rpc).not.toHaveBeenCalled()
  for (const q of ['?site_id=' + site, '?url=https://outside.test', '?after=garbage', '?query=1&query=2', '?query=' + 's'.repeat(201)]) {
    expect((await GET(request(q))).status).toBe(400)
  }
  rpc.mockReturnValueOnce(ok({ editor: false, assistant: true, media: true }))
  expect((await GET(request())).status).toBe(403); expect(catalog).not.toHaveBeenCalled()
  for (const [code, expected] of [['42501', 403], ['PGRST202', 503]] as const) {
    catalog.mockResolvedValueOnce({ data: null, error: { code, message: 'Never show SQL or paths' } })
    const response = await GET(request()); expect(response.status).toBe(expected); expect(await response.text()).not.toContain('Never show')
  }
  catalog.mockResolvedValueOnce(ok({ error: { code: 'forbidden' } }))
  expect((await GET(request())).status).toBe(403)
  expect(from).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled()
})