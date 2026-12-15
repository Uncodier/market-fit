/** @jest-environment node */
import { createHash, randomUUID } from 'node:crypto'
import { crc32 } from 'node:zlib'
import sharp from 'sharp'
import { type CanvasAccess } from '@/lib/canvas/api/server'
import { sourceAttester } from '@/lib/canvas/media/attestation'
import { verifyCanvasSource } from '@/lib/canvas/media/verify-source'
import { downloadWorkspaceImage, readWorkspaceImages, sameWorkspaceImage, type WorkspaceImage } from '@/lib/canvas/media/workspace-images'
import { maxCanvasImageBytes } from '@/lib/canvas/source-formats'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/canvas/media/attestation', () => ({ sourceAttester: jest.fn() }))

const id = randomUUID(), object = randomUUID(), siteId = randomUUID(), userId = randomUUID(), name = 'Fixture image'
const signal = new AbortController().signal, hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const metadata = (data: Uint8Array, mime: WorkspaceImage['mime'] = 'image/png') => ({
  id, digest: hash(data), mime, bytes: data.length, object_id: object, object_version: 'v1',
})
const ok = (data: unknown) => ({ data, error: null })
const from = jest.fn(), upload = jest.fn(), download = jest.fn(), asStream = jest.fn(), rpc = jest.fn(), lookup = jest.fn(), attest = jest.fn()
const access: CanvasAccess = { db: { rpc, storage: { from } } as unknown as CanvasAccess['db'],
  siteId, userId, features: { editor: true, media: false, assistant: false } }
const format = { mime: 'image/png', ext: 'png' }
const verify = (data: Uint8Array, type = format, ordinaryImage = true) =>
  verifyCanvasSource(access, id, name, data, type, signal, { ordinaryImage })
const make = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#789abc' } })
let png: Buffer, unreadable: Buffer, animatedWebp: Buffer, apng: Buffer
beforeAll(async () => {
  png = await make(8, 3).png().toBuffer()
  unreadable = Buffer.from(png)
  const i = unreadable.indexOf('IDAT'), end = i + 4 + unreadable.readUInt32BE(i - 4)
  unreadable[i + 6] ^= 0xff
  unreadable.writeUInt32BE(crc32(unreadable.subarray(i, end)), end)
  expect(await sharp(unreadable).metadata()).toMatchObject({ width: 8, height: 3, format: 'png' }) // Real header, broken compressed pixels.
  const ctl = Buffer.alloc(20)
  ctl.writeUInt32BE(8); ctl.write('acTL', 4); ctl.writeUInt32BE(2, 8); ctl.writeUInt32BE(crc32(ctl.subarray(4, 16)), 16)
  apng = Buffer.concat([png.subarray(0, 33), ctl, png.subarray(33)])
  const frames = Buffer.concat([Buffer.alloc(8 * 4 * 4, 0xaa), Buffer.alloc(8 * 4 * 4, 0x32)])
  animatedWebp = await sharp(frames, { raw: { width: 8, height: 8, channels: 4, pageHeight: 4 } }).webp({ delay: [100, 150] }).toBuffer()
  expect((await sharp(animatedWebp).metadata()).pages).toBe(2)
})

function stored(data: Uint8Array, open = false) {
  const cancel = jest.fn()
  asStream.mockImplementation(() => ok(new ReadableStream({ start(c) { c.enqueue(data); if (!open) c.close() }, cancel })))
  return cancel
}
beforeEach(() => {
  jest.resetAllMocks()
  from.mockReturnValue({ upload, download }); upload.mockResolvedValue({ error: null }); download.mockReturnValue({ asStream }); stored(png)
  lookup.mockReturnValue(ok([metadata(png)])); attest.mockReturnValue(ok(true))
  jest.mocked(sourceAttester).mockReturnValue({ rpc: attest } as unknown as ReturnType<typeof sourceAttester>)
  rpc.mockImplementation((op, args) => {
    switch (op) {
      case 'canvas_admit_source': return ok({ id, name, mime: args.p_mime })
      case 'canvas_workspace_images': return { abortSignal: lookup }
      case 'canvas_source_generation': return ok({ id: object, version: 'v1' })
      case 'canvas_verify_source': return ok(true)
      default: throw Error('Unexpected RPC')
    }
  })
})

it.each([['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp']] as const)(
  'confirms an ordinary %s by non-overwrite upload, exact private bytes and generation; returns only oriented dimensions and identity', async (mime, ext) => {
    const bytes = mime === 'image/png' ? png : mime === 'image/webp' ? await make(8, 3).webp().toBuffer()
      : await make(8, 3).jpeg().withMetadata({ orientation: 6 }).toBuffer()
    const proof = metadata(bytes, mime), key = `${siteId}/${id}/${proof.digest}.${ext}`
    lookup.mockReturnValue(ok([proof])); stored(bytes); upload.mockResolvedValue({ error: { status: 409 } })
    const response = await verify(bytes, { mime, ext })
    expect(response.status).toBe(201); expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toEqual({ id, name, mime, kind: 'image', workspaceImageDigest: proof.digest,
      imageSize: mime === 'image/jpeg' ? { width: 3, height: 8 } : { width: 8, height: 3 } })
    expect(upload).toHaveBeenCalledWith(key, bytes, { contentType: mime, cacheControl: '0', upsert: false })
    expect(download).toHaveBeenCalledWith(key, {}, expect.objectContaining({ cache: 'no-store', redirect: 'error' }))
    expect(rpc.mock.calls.map(([op]) => op)).toEqual(['canvas_admit_source', 'canvas_workspace_images', 'canvas_workspace_images'])
    expect(lookup.mock.invocationCallOrder[0]).toBeLessThan(asStream.mock.invocationCallOrder[0])
    expect(lookup.mock.invocationCallOrder[1]).toBeGreaterThan(asStream.mock.invocationCallOrder[0])
    expect(from.mock.calls.every(([bucket]) => bucket === 'canvas-sources')).toBe(true); expect(sourceAttester).not.toHaveBeenCalled()
    expect(await downloadWorkspaceImage(access, proof, signal, 'not_found')).toEqual(new Uint8Array(bytes))
  })

it('keeps the default attested image path for existing callers when not selecting ordinary playback', async () => {
  const response = await verifyCanvasSource(access, id, name, png, format, signal)
  expect(response.status).toBe(201); expect(await response.json()).toEqual({ id, name, mime: 'image/png', kind: 'image' })
  expect(rpc.mock.calls.map(([op]) => op)).toEqual(['canvas_admit_source', 'canvas_source_generation', 'canvas_verify_source'])
  expect(attest.mock.calls).toEqual([['canvas_attest_source', { p_site_id: siteId, p_asset_id: id, p_actor: userId,
    p_digest: hash(png), p_mime: 'image/png', p_size: png.length, p_object: object, p_generation: 'v1' }]])
})

it('rejects bad signatures, wrong extension, animation (including APNG), truncated containers and unreadable pixels before admission', async () => {
  for (const data of [Buffer.from('<svg/>'), png.subarray(0, 41), unreadable, apng]) await expect(verify(data)).rejects.toMatchObject({ code: 'asset_unavailable' })
  await expect(verify(animatedWebp, { mime: 'image/webp', ext: 'webp' })).rejects.toMatchObject({ code: 'asset_unavailable' })
  await expect(verify(png, { mime: 'image/png', ext: 'jpg' })).rejects.toMatchObject({ code: 'asset_unavailable' })
  expect(rpc).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled()
})

it('rejects oversized images by byte count, pixel area, or longest edge before any write', async () => {
  await expect(verify(new Uint8Array(maxCanvasImageBytes + 1))).rejects.toMatchObject({ code: 'payload_too_large' })
  for (const [w, h] of [[4097, 4097], [1, 16385]]) {
    await expect(verify(await make(w, h).png().toBuffer())).rejects.toMatchObject({ code: 'asset_unavailable' })
  }
  expect(rpc).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled()
})

it('rejects unauthorized upload or lookup; retries only a timed-out confirmation read, not writes', async () => {
  upload.mockResolvedValueOnce({ error: { statusCode: '403' } }); await expect(verify(png)).rejects.toMatchObject({ code: 'forbidden' })
  expect(lookup).not.toHaveBeenCalled(); expect(download).not.toHaveBeenCalled()
  lookup.mockReturnValueOnce({ data: null, error: { code: '42501' } }); await expect(verify(png)).rejects.toMatchObject({ code: 'forbidden' })
  expect(lookup).toHaveBeenCalledTimes(1); expect(download).not.toHaveBeenCalled()
  upload.mockClear(); lookup.mockClear().mockReturnValueOnce(ok([metadata(png)])).mockReturnValueOnce({ error: { code: '57014' } })
  expect((await verify(png)).status).toBe(201); expect(lookup).toHaveBeenCalledTimes(3)
  expect(upload).toHaveBeenCalledTimes(1); expect(download).toHaveBeenCalledTimes(1); expect(sourceAttester).not.toHaveBeenCalled()
})

it('refuses missing, duplicate, unrequested or malformed metadata and never downloads another key or unbounded stream', async () => {
  const valid = metadata(png)
  for (const rows of [[], [valid, valid], [{ ...valid, id: randomUUID() }], [{ ...valid, object_key: 'another-key' }],
    [{ ...valid, mime: 'image/gif' }], [{ ...valid, digest: 'a'.repeat(64) }], [{ ...valid, bytes: maxCanvasImageBytes + 1 }],
    [{ ...valid, object_version: ' ' }]]) {
    lookup.mockReturnValueOnce(ok(rows)); await expect(verify(png)).rejects.toThrow()
  }
  expect(download).not.toHaveBeenCalled()
  rpc.mockClear()
  expect(await readWorkspaceImages(access, [], signal)).toEqual(new Map())
  for (const ids of [[id, id], Array.from({ length: 25 }, () => randomUUID())]) {
    await expect(readWorkspaceImages(access, ids, signal)).rejects.toMatchObject({ code: 'unavailable' })
  }
  expect(rpc).not.toHaveBeenCalled()
  from.mockClear()
  await expect(downloadWorkspaceImage(access, { ...valid, bytes: maxCanvasImageBytes + 1 }, signal, 'not_found')).rejects.toMatchObject({ code: 'not_found' })
  expect(from).not.toHaveBeenCalled()
})

it('rejects post-read access loss or generation replacement and treats every field as part of the source identity', async () => {
  const valid = metadata(png)
  expect(sameWorkspaceImage(valid, { ...valid })).toBe(true)
  for (const change of [{ digest: 'a'.repeat(64) }, { id: randomUUID() }, { bytes: 12 }, { mime: 'image/webp' } as const,
    { object_id: randomUUID() }, { object_version: 'v2' }]) expect(sameWorkspaceImage(valid, { ...valid, ...change })).toBe(false)
  for (const latest of [[], [{ ...valid, object_version: 'v2' }]]) {
    lookup.mockReturnValueOnce(ok([valid])).mockReturnValueOnce(ok(latest)); await expect(verify(png)).rejects.toMatchObject({ code: 'unavailable' })
  }
  expect(download).toHaveBeenCalledTimes(2); expect(sourceAttester).not.toHaveBeenCalled()
})

it('bounds the readback at the exact immutable size, verifies hashes, and checks pixels even for matching untrusted Storage metadata', async () => {
  const cancel = stored(Buffer.concat([png, Buffer.alloc(1)]), true)
  await expect(verify(png)).rejects.toMatchObject({ code: 'unavailable' }); expect(cancel).toHaveBeenCalledTimes(1)
  stored(png.subarray(1)); await expect(verify(png)).rejects.toMatchObject({ code: 'unavailable' })
  const changed = Buffer.from(png); changed[50] ^= 0xff
  stored(changed); await expect(verify(png)).rejects.toMatchObject({ code: 'unavailable' })
  for (const bytes of [Buffer.from('<svg/>'), apng, unreadable]) {
    stored(bytes); await expect(downloadWorkspaceImage(access, metadata(bytes), signal, 'not_found')).rejects.toMatchObject({ code: 'not_found' })
  }
  stored(animatedWebp); await expect(downloadWorkspaceImage(access, metadata(animatedWebp, 'image/webp'), signal, 'not_found'))
    .rejects.toMatchObject({ code: 'not_found' })
})