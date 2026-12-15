/** @jest-environment node */
import { uploadCanvasImage } from '@/app/components/canvas/editor/canvas-image-upload'
import { saveDemoImage } from '@/app/canvas/demo/recorded-media'

jest.mock('@/app/canvas/demo/recorded-media', () => ({ saveDemoImage: jest.fn() }))

const key = 'aa000001-0000-4000-8000-000000000001'
const target = { actor: 'aa000001-0000-4000-8000-000000000002', site: 'aa000001-0000-4000-8000-000000000003' }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWB8AAAAASUVORK5CYII=', 'base64')
const image = new File([png], 'photo.png', { type: 'application/octet-stream' })
const asset = { id: key, name: image.name, kind: 'image', mime: 'image/png' }
const fetchMock = jest.fn(), close = jest.fn(), decode = jest.fn(async () => ({ width: 1, height: 1, close }))
const signal = new AbortController().signal
const originalFetch = globalThis.fetch, originalDecode = globalThis.createImageBitmap

beforeEach(() => {
  jest.clearAllMocks()
  Object.assign(globalThis, { fetch: fetchMock, createImageBitmap: decode })
})
afterEach(() => Object.assign(globalThis, { fetch: originalFetch, createImageBitmap: originalDecode }))

test('uploads checked raster bytes through the scoped library and accepts only a matching asset', async () => {
  fetchMock.mockResolvedValueOnce(Response.json(asset, { status: 201 }))
  await expect(uploadCanvasImage(image, key, target, signal)).resolves.toEqual({ asset, width: 1, height: 1 })
  expect(fetchMock).toHaveBeenCalledWith('/api/canvases/library-assets', expect.objectContaining({
    method: 'POST', signal, credentials: 'same-origin', mode: 'same-origin', redirect: 'error',
    headers: { 'Content-Type': 'image/png', 'X-Canvas-Image-Mode': 'workspace', 'X-Canvas-Filename': image.name, 'Idempotency-Key': key,
      'X-Canvas-Expected-Site': target.site, 'X-Canvas-Expected-Actor': target.actor },
  }))
  expect(Buffer.from(await fetchMock.mock.lastCall![1].body.arrayBuffer())).toEqual(png)
  expect(close).toHaveBeenCalledTimes(1)
  fetchMock.mockResolvedValueOnce(Response.json({ ...asset, id: target.site }))
  await expect(uploadCanvasImage(image, key, target, signal)).rejects.toThrow('The saved asset does not match this image.')
})

test('keeps demo uploads local and rejects invalid or undecodable files before storage', async () => {
  const demoSite = 'demo-habituall'
  jest.mocked(saveDemoImage).mockImplementation(async (_site, image) => ({ ...image, importedAt: 1 }))
  await expect(uploadCanvasImage(image, key, { demoSite }, signal)).resolves.toMatchObject({ asset })
  expect(saveDemoImage).toHaveBeenCalledWith(demoSite, asset, expect.any(ArrayBuffer))
  await expect(uploadCanvasImage(new File(['<svg></svg>'], 'bad.png', { type: 'image/png' }), key, { demoSite }, signal))
    .rejects.toThrow('Choose a PNG, JPEG, or WebP image.')
  decode.mockRejectedValueOnce(new Error('Bad image'))
  await expect(uploadCanvasImage(image, key, { demoSite }, signal)).rejects.toThrow('Choose a readable, static image')
  expect(saveDemoImage).toHaveBeenCalledTimes(1)
  expect(fetchMock).not.toHaveBeenCalled()
})