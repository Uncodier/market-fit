/** @jest-environment node */
import { chromium, type Page } from 'playwright'
import { parseCanvasDocument } from '@/lib/canvas/document'
import { sourceAttester, attestBindings } from '@/lib/canvas/media/attestation'
import { createClient } from '@/lib/supabase/server'
import bundleComponents from '../../scripts/e2e/canvas-offline/bundle.cjs'
import { install, origin } from '../../scripts/e2e/canvas-offline/requests.cjs'
import ids from '../../scripts/e2e/canvas-offline/identity.json'
import { sha256 } from './workspace-video-journey-fixture'
import { api, editor, imageJourneyStore, installImageRoutes, library, posterUrl, size } from './workspace-image-journey-fixture'

jest.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '1.1.1.1', family: 4 }] }))
jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ isUserClientKey: () => true }))
jest.mock('@/lib/canvas/media/attestation', () => ({ sourceAttesterConfigured: () => false, sourceAttester: jest.fn(), attestBindings: jest.fn() }))

async function expectOriginalPixels(page: Page, expectedHash: string) {
  const stage = page.locator('iframe[title="Canvas design stage"]'), frame = stage.contentFrame()
  const image = frame.locator('img[data-cv-media][src^="blob:"]')
  await image.waitFor({ state: 'visible' })
  await frame.locator('[data-cv-fallback]').waitFor({ state: 'hidden' })
  expect(await stage.getAttribute('sandbox')).toBe('allow-scripts')
  const rendered = await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))
    return { origin: self.origin, width: img.naturalWidth, height: img.naturalHeight,
      pixelHash: Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') }
  })
  expect(rendered).toEqual({ origin: 'null', ...size, pixelHash: expectedHash })
}

test('Import and insert autosaves a new private image and reopens its full-resolution pixels without the public original', async () => {
  const store = await imageJourneyStore(), { bytes, row } = store.original
  const digest = sha256(bytes), importUrl = `${origin}${library}/${row.id}/import`
  const rpc = jest.spyOn(store.db, 'rpc')
  jest.mocked(createClient).mockResolvedValue(store.db)
  const upstream = jest.mocked(fetch).mockReset().mockImplementation(async () => { throw Error('Unexpected server fetch') })
  upstream.mockImplementationOnce(async url => {
    if (url !== row.file_path) throw Error('Import must read the original, not the shelf poster')
    return new Response(new Uint8Array(bytes), { headers: { 'content-type': row.file_type, 'content-length': String(bytes.length) } })
  })

  const bundle = await bundleComponents(), browser = await chromium.launch({ args: ['--disable-background-networking'] })
  const errors: string[] = []
  async function freshContext() {
    const context = await browser.newContext({ offline: true, viewport: { width: 1440, height: 900 } })
    context.setDefaultTimeout(10_000)
    await context.addCookies([{ name: 'mf_current_site_id', value: ids.site, url: origin }])
    const shell = await install(context, bundle)
    await installImageRoutes(context, store.poster, shell.errors)
    context.on('page', page => page.on('pageerror', e => errors.push(e.message)))
    return { context, page: await context.newPage(), shell }
  }
  try {
    const first = await freshContext(), { page } = first
    const [catalog] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === library), page.goto(editor),
    ])
    expect(catalog.status()).toBe(200)
    expect(await catalog.json()).toMatchObject({ can_upload: true, workspace_media_only: true,
      items: store.rows.map(r => ({ id: r.id, kind: 'image', mime: r.file_type, importable: true, insertable: false,
        preview: { type: 'image', url: posterUrl } })) })
    const tile = page.getByRole('region',{name:'Browse assets'}).getByRole('button', { name: row.name, exact: true })
    await tile.getByText('Available to import', { exact: true }).waitFor()
    await tile.click()
    expect(await tile.locator('img').evaluate(async (img: HTMLImageElement) => {
      await img.decode(); return [img.naturalWidth, img.naturalHeight]
    })).toEqual([8, 8])
    const footer = page.getByRole('group', { name: 'Selected asset' })
    const action = footer.getByRole('button', { name: 'Import and insert', exact: true })
    await action.waitFor()
    const bounds = await footer.boundingBox(), sidebar = await page.getByRole('complementary', { name: 'Project sidebar' }).boundingBox()
    expect(bounds && sidebar && Math.abs(bounds.y + bounds.height - sidebar.y - sidebar.height)).toBeLessThan(2)
    expect(upstream).not.toHaveBeenCalled(); expect(store.revisions).toHaveLength(1)

    const [receipt] = await Promise.all([page.waitForResponse(importUrl), action.click()])
    expect(receipt.status()).toBe(201)
    const assetId = receipt.request().headers()['idempotency-key']
    expect(assetId).toMatch(/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/); expect(assetId).not.toBe(row.id)
    expect(await receipt.json()).toEqual({ id: assetId, sourceId:row.id, operationId:assetId, kind: 'image', mime: row.file_type, name: row.name, workspaceImageDigest: digest, imageSize: size })
    await tile.getByText('Canvas-ready', {exact:true}).waitFor()
    expect(await tile.count()).toBe(1); expect(await tile.locator('img').getAttribute('src')).toBe(posterUrl)
    await page.getByText('Saved v2', { exact: true }).waitFor() // No manual Save or test timer.
    expect(store.revisions).toHaveLength(2)
    const saved = store.revisions[1], images = parseCanvasDocument(saved).layers.filter(l => l.kind === 'image')
    expect(images).toHaveLength(1)
    expect(images[0]).toMatchObject({ name: row.name, attrs: { 'data-workspace-image': `${assetId}:${digest}` } })
    expect(images[0].w / images[0].h).toBeCloseTo(size.width / size.height)
    expect(saved).not.toContain(row.id); expect(saved).not.toMatch(/data-asset-id|data:image\/|blob:|https?:|canvas-sources|\/api\/canvases/)
    await expectOriginalPixels(page, store.pixelHash)
    await first.context.close(); expect(first.shell.errors).toEqual([])

    // No tab state, local storage, cached catalog, object URLs, or usable upstream original.
    rpc.mockClear()
    const reopened = await freshContext(), revisionUrl = `${origin}${api}/versions/2/workspace-images/${assetId}?digest=${digest}`
    const [snapshot, raster] = await Promise.all([
      reopened.page.waitForResponse(origin + api), reopened.page.waitForResponse(revisionUrl), reopened.page.goto(editor),
    ])
    expect(await snapshot.json()).toMatchObject({ version: 2, html: saved })
    expect(raster.status()).toBe(200); expect(raster.headers()['cache-control']).toBe('private, no-store')
    expect(raster.headers()['content-type']).toBe(row.file_type); expect(sha256(await raster.body())).toBe(digest)
    await reopened.page.getByText('Saved v2', { exact: true }).waitFor()
    await expectOriginalPixels(reopened.page, store.pixelHash)
    expect(rpc).toHaveBeenCalledWith('canvas_workspace_images', { p_site_id: ids.site, p_asset_ids: [assetId] })
    expect(store.revisions).toHaveLength(2)
    const ready = reopened.page.getByRole('region',{name:'Browse assets'}).getByRole('button',{name:row.name,exact:true})
    await ready.getByText('Canvas-ready',{exact:true}).waitFor()
    expect(await ready.count()).toBe(1)
    await ready.click(); await reopened.page.getByRole('button',{name:'Insert at playhead',exact:true}).click()
    await reopened.page.getByText('Saved v3',{exact:true}).waitFor()
    expect(parseCanvasDocument(store.revisions[2]).layers.filter(l=>l.kind==='image').map(l=>l.attrs['data-workspace-image'])).toEqual([`${assetId}:${digest}`,`${assetId}:${digest}`])
    expect(upstream).toHaveBeenCalledTimes(1); expect(sourceAttester).not.toHaveBeenCalled(); expect(attestBindings).not.toHaveBeenCalled()
    expect(reopened.shell.errors).toEqual([]); expect(errors).toEqual([])
  } finally { await browser.close() }
}, 90_000)
