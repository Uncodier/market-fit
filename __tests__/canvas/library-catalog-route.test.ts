/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { GET } from '@/app/api/canvases/library-assets/route'
import { createClient } from '@/lib/supabase/server'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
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
const auth = jest.fn(), rpc = jest.fn(), catalog = jest.fn(), from = jest.fn(), storage = jest.fn()
const publicRows = { select: jest.fn(), eq: jest.fn(), in: jest.fn(), limit: jest.fn(), abortSignal: jest.fn() }
const candidate = (a: typeof photo, tail: string, extra = {}) => ({ id: a.id, file_type: a.file_type, is_public: true, site_id: site,
  file_path: publicRoot + tail, ...extra })
const dto = (a: typeof photo, kind: string, preview: unknown) => ({ id: a.id, name: a.name, mime: a.file_type, insertable: a.insertable, kind, preview })

beforeEach(() => {
  jest.resetAllMocks()
  process.env.CANVAS_SOURCE_ATTESTATION_ENABLED = 'true'
  auth.mockResolvedValue({ data: { user: { id: actor, role: 'authenticated' } } })
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser: auth }, rpc, from, storage: { from: storage } })
  rpc.mockImplementation(name => {
    if (name === 'read_canvas_features') return ok({ editor: true, assistant: false, media: false })
    if (name === 'canvas_asset_catalog') return { abortSignal: catalog }
    throw new Error('Unexpected RPC')
  })
  from.mockReturnValue(publicRows)
  for (const step of [publicRows.select, publicRows.eq, publicRows.in, publicRows.limit]) step.mockReturnValue(publicRows)
})
afterAll(() => { delete process.env.CANVAS_SOURCE_ATTESTATION_ENABLED })

it('presents a real page as inert DTOs; only a verified source is eligible for insertion', async () => {
  const items = [image, staged, large, svg, font, photo, poster, movie]
  catalog.mockResolvedValue(ok({ items, next: cursor, can_upload: true, private_path: 'secret' }))
  publicRows.abortSignal.mockResolvedValue(ok([
    candidate(photo, 'orchard.avif'), candidate(poster, 'tour.mp4', { thumbnail: 'https://not-permitted.test/preview.png', cover: publicRoot + 'poster.png' }),
    candidate(movie, 'footage.mov'), candidate(staged, 'never.png'),
  ]))
  const response = await GET(request(`?query=%20mid%25%20&after=${cursor}`))
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(await response.json()).toEqual({ items: [dto(image, 'image', { type: 'private' }), dto(staged, 'image', null),
    dto(large, 'image', null), dto(svg, 'svg', null), dto(font, 'font', null), dto(photo, 'image', { type: 'image', url: publicRoot + 'orchard.avif' }),
    dto(poster, 'video', { type: 'image', url: publicRoot + 'poster.png' }), dto(movie, 'video', { type: 'video', url: publicRoot + 'footage.mov' })],
    next: cursor, can_upload: true })
  expect(rpc.mock.calls).toEqual([['read_canvas_features', { p_site_id: site }],
    ['canvas_asset_catalog', { p_site_id: site, p_query: 'mid%', p_after: cursor, p_limit: 24 }]])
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
  expect(await response.json()).toEqual({ items: items.map(a => dto(a, 'image', null)), next: null, can_upload: false })
  expect(storage).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('does not query private locators or require media, upload or assistant rollout to browse', async () => {
  delete process.env.CANVAS_SOURCE_ATTESTATION_ENABLED
  catalog.mockResolvedValue(ok({ items: [image, staged], next: null, can_upload: true }))
  expect(await (await GET(request())).json()).toEqual({ items: [dto(image, 'image', { type: 'private' }), dto(staged, 'image', null)], next: null, can_upload: false })
  expect(from).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled()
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