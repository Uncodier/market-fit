/** @jest-environment node */
import { chromium, type Page } from 'playwright'
import { GET as catalog, POST as upload } from '@/app/api/canvases/library-assets/route'
import { GET as snapshot } from '@/app/api/canvases/[canvasId]/route'
import { POST as command } from '@/app/api/canvases/[canvasId]/commands/route'
import { GET as playback } from '@/app/api/canvases/[canvasId]/versions/[version]/workspace-videos/[assetId]/route'
import { sourceAttester, attestBindings } from '@/lib/canvas/media/attestation'
import { createClient } from '@/lib/supabase/server'
import { parseCanvasDocument } from '@/lib/canvas/document'
import bundleComponents from '../../scripts/e2e/canvas-offline/bundle.cjs'
import { install, origin } from '../../scripts/e2e/canvas-offline/requests.cjs'
import ids from '../../scripts/e2e/canvas-offline/identity.json'
import { redClip, sha256, videoJourneyStore } from './workspace-video-journey-fixture'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ isUserClientKey: () => true }))
jest.mock('@/lib/canvas/media/attestation', () => ({ sourceAttester: jest.fn(), attestBindings: jest.fn(), sourceAttesterConfigured: () => false }))

const editor = `${origin}/canvas/${ids.id}`, api = `/api/canvases/${ids.id}`, library = '/api/canvases/library-assets'
const canvasParams = { params: Promise.resolve({ canvasId: ids.id }) }

async function expectRedFrame(page: Page) {
  const stage = page.locator('iframe[title="Canvas design stage"]')
  await stage.contentFrame().locator('video[src^="blob:"]').waitFor({ state: 'visible' })
  await stage.contentFrame().locator('[data-cv-fallback]').waitFor({ state: 'hidden' })
  expect(await stage.getAttribute('sandbox')).toBe('allow-scripts')
  const frame = await (await stage.elementHandle())!.contentFrame()
  if (!frame) throw Error('The design frame did not mount')
  await frame.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= HTMLMediaElement.HAVE_CURRENT_DATA, undefined, { timeout: 8_000 })
  const sample = await frame.locator('video').evaluate((v: HTMLVideoElement) => {
    const pixel = document.createElement('canvas').getContext('2d')!
    pixel.drawImage(v, 0, 0, 1, 1)
    return { width: v.videoWidth, height: v.videoHeight, rgb: [...pixel.getImageData(0, 0, 1, 1).data] }
  })
  expect(sample).toMatchObject({ width: 32, height: 24 })
  expect(sample.rgb[0]).toBeGreaterThan(220); expect(Math.max(...sample.rgb.slice(1, 3))).toBeLessThan(30)
}

test('a workspace video uploaded and inserted at the playhead autosaves and renders the same private clip on reopen', async () => {
  const store = videoJourneyStore(), name = 'Red studio take.webm', digest = sha256(redClip)
  jest.mocked(createClient).mockResolvedValue(store.db)
  const bundle = await bundleComponents(), browser = await chromium.launch({ args: ['--disable-background-networking'] })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await context.addCookies([{ name: 'mf_current_site_id', value: ids.site, url: origin }])
    const shell = await install(context, bundle) // Local component bundle + identity projection; all other network is denied.
    const errors: string[] = shell.errors
    let uploadRequests = 0, releaseReceipt!: () => void
    const receiptGate = new Promise<void>(resolve => { releaseReceipt = resolve })
    context.on('page', p => { p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message)) })

    // Override the harness's Canvas HTTP fixtures: pass the browser's actual requests through
    // production handlers. Only RPC/session/Storage are in memory. Nothing listens at this origin.
    await context.route(`${origin}/api/canvases/**`, async route => {
      const req = route.request(), url = new URL(req.url()), method = req.method(), path = url.pathname
      try {
        const headers = new Headers(await req.allHeaders())
        headers.set('host', url.host) // Set by the HTTP listener in a live request.
        expect(headers.get('x-canvas-expected-site')).toBe(ids.site)
        expect(headers.get('x-canvas-expected-actor')).toBe(ids.actor)
        const data = req.postDataBuffer()
        const request = new Request(url, { method, headers, body: data && new Uint8Array(data) })
        let response: Response
        if (path === library && method === 'GET') response = await catalog(request)
        else if (path === library && method === 'POST') {
          uploadRequests++
          expect(req.resourceType()).toBe('xhr')
          response = await upload(request)
          await receiptGate
        }
        else if (path === api && method === 'GET') response = await snapshot(request, canvasParams)
        else if (path === `${api}/commands` && method === 'POST') response = await command(request, canvasParams)
        else {
          const match = path.match(/^\/api\/canvases\/([^/]+)\/versions\/(\d+)\/workspace-videos\/([^/]+)$/)
          if (!match || method !== 'GET') throw Error(`Unexpected Canvas request: ${method} ${path}`)
          const [, canvasId, version, assetId] = match
          response = await playback(request, { params: Promise.resolve({ canvasId, version, assetId }) })
        }
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) })
      } catch (error) { errors.push(String(error)); await route.abort() }
    })

    const page = await context.newPage()
    await page.goto(editor)
    await page.getByRole('button', { name: 'Add asset' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add asset' }), confirm = dialog.getByRole('button', { name: 'Confirm', exact: true })
    expect(await confirm.isDisabled()).toBe(true)
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), dialog.getByRole('button', { name:'Select file' }).click()])
    await chooser.setFiles({ name, mimeType: 'video/webm', buffer: redClip })
    await dialog.getByText(name, { exact: true }).waitFor()
    expect(await confirm.isEnabled()).toBe(true)
    expect(uploadRequests).toBe(0)

    const [receipt] = await Promise.all([
      page.waitForResponse(r => r.url() === origin + library && r.request().method() === 'POST'),
      (async () => {
        try {
          await confirm.click()
          // Routing pauses the XHR before real network transfer; don't synthesize upload events here.
          await page.getByRole('progressbar', { name: `Upload progress for ${name}` }).waitFor()
          expect(await page.getByRole('button', { name: 'Insert at playhead' }).count()).toBe(0)
        } finally { releaseReceipt() }
      })(),
    ])
    expect(receipt.status()).toBe(201)
    const assetId = receipt.request().headers()['idempotency-key']
    expect(await receipt.json()).toEqual({ id: assetId, workspaceVideoDigest: digest, kind: 'video', mime: 'video/webm', name, videoSize: { width: 32, height: 24 } })
    const ready = page.getByRole('button', { name, exact:true })
    await ready.waitFor(); expect(await ready.getAttribute('draggable')).toBe('true')
    expect(await ready.getAttribute('aria-pressed')).toBe('true')
    expect(store.revisions).toHaveLength(1)

    await page.getByRole('button', { name: 'Step forward one frame' }).click()
    const at = Number(await page.getByRole('slider', { name: 'Playhead (ms)' }).inputValue())
    expect(at).toBeGreaterThan(0)
    await page.getByRole('group', { name: 'Selected asset' }).getByRole('button', { name: 'Insert at playhead' }).click()
    await page.getByText('Saved v2', { exact: true }).waitFor() // No Save now, flush(), or simulated timer.
    expect(store.revisions).toHaveLength(2)
    const saved = store.revisions[1], videos = parseCanvasDocument(saved).layers.filter(layer => layer.kind === 'video')
    expect(videos).toHaveLength(1)
    expect(videos[0]).toMatchObject({ name, inMs: at, attrs: { 'data-workspace-video': `${assetId}:${digest}` } })
    expect(saved).not.toMatch(/data-asset-id|canvas-sources|\/api\/canvases|blob:/)
    await expectRedFrame(page)
    await page.close()

    // A new tab has neither the editor session, its object URLs, nor the selected upload tile.
    const reopened = await context.newPage(), successfulReads: string[] = []
    reopened.on('response', r => { if (r.ok() && r.request().method() === 'GET') successfulReads.push(r.url()) })
    await reopened.goto(editor)
    await reopened.getByText('Saved v2', { exact: true }).waitFor()
    await reopened.getByRole('button', { name: `Clip: ${name}` }).waitFor()
    await reopened.getByRole('button', { name: 'Step forward one frame' }).click()
    await expectRedFrame(reopened)
    expect(successfulReads).toContain(origin + api)
    expect(successfulReads).toContain(`${origin}${api}/versions/2/workspace-videos/${assetId}?digest=${digest}`)
    expect(store.revisions).toHaveLength(2)
    expect(sourceAttester).not.toHaveBeenCalled(); expect(attestBindings).not.toHaveBeenCalled()
    expect(uploadRequests).toBe(1)
    expect(errors).toEqual([])
  } finally { await browser.close() }
}, 90_000)