/** @jest-environment node */
import { chromium, webkit, type Browser, type Frame, type Page } from 'playwright'
import { createCanvasStarter, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { frameAssetBytes } from '@/lib/canvas/frame-assets'
import { createFrameDocument, createFrameIdentity, frameSample } from '@/lib/canvas/frame-document'
import { portraitClip } from './portrait-video-fixture'

const doc = parseCanvasDocument(insertCanvasLayer(parseCanvasDocument(createCanvasStarter({ title: 'Playback' })), {
  id: 'shot', kind: 'video', name: 'https://private.invalid/video?token=hidden', width: 48, height: 80, inMs: 100, outMs: 3200,
}).replace('data-layer-id="shot"', 'data-layer-id="shot" data-media-offset-ms="250"'))
const index = doc.layers.findIndex(l => l.id === 'shot')

declare global {
  interface Window {
    sampleVideo: (time: number, playing: boolean) => void
    playbackReady: boolean
    playbackFinished: boolean
    videoEvidence: { starts: number; seeks: number; frames: number[]; presented: number; startedMuted: boolean }
    mediaDecoded: boolean
  }
}

async function mount(page: Page, broken = false) {
  // Observe events and actually presented frames without instructing the media element to play or seek.
  await page.addInitScript(() => {
    const evidence: Window['videoEvidence'] = { starts: 0, seeks: 0, frames: [], presented: 0, startedMuted: false }
    window.videoEvidence = evidence
    document.addEventListener('play', () => evidence.starts++, true)
    document.addEventListener('playing', e => { if (e.target instanceof HTMLVideoElement) evidence.startedMuted = e.target.muted }, true)
    document.addEventListener('seeking', () => evidence.seeks++, true)
    document.addEventListener('loadeddata', event => {
      const v = event.target
      if (!(v instanceof HTMLVideoElement)) return
      parent.postMessage('fixture-decoded', '*')
      const next: VideoFrameRequestCallback = (_, meta) => {
        evidence.frames.push(meta.mediaTime); evidence.presented = meta.presentedFrames; v.requestVideoFrameCallback(next)
      }
      v.requestVideoFrameCallback(next)
    }, { capture: true, once: true })
  })
  const identity = createFrameIdentity(), srcdoc = createFrameDocument(doc, 'preview', identity)
  const sample = Array.from(frameSample(doc, 100)), bytes = broken ? portraitClip.subarray(0, 32) : portraitClip
  const base64 = Buffer.from(frameAssetBytes('video', 'video/mp4', bytes)).toString('base64')
  await page.setContent('<button>Play</button>')
  await page.evaluate(({ session, srcdoc, sample, base64, index }) => {
    const iframe = document.createElement('iframe'), channel = new MessageChannel()
    window.addEventListener('message', e => {
      if (e.source === iframe.contentWindow && e.data === 'fixture-decoded') window.mediaDecoded = true
    })
    iframe.setAttribute('sandbox', 'allow-scripts'); iframe.referrerPolicy = 'no-referrer'
    iframe.onload = () => iframe.contentWindow!.postMessage(['canvas-bind-v1', session], '*', [channel.port2])
    window.sampleVideo = (time, playing) => {
      const packet = new Float64Array(sample)
      packet.set([time >= 100 && time < 3200 ? 1 : 0, (250 + Math.max(0, Math.min(3100, time - 100))) / 1000], index * 9 + 7)
      channel.port1.postMessage([session, 'seek', packet, playing, 1], [packet.buffer])
    }
    channel.port1.onmessage = ({ data }) => {
      if (data[0] !== session || data[1] !== 'ready') return
      window.sampleVideo(100, false)
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      channel.port1.postMessage([session, 'asset', [index], 'video/mp4', bytes.buffer, 'media'], [bytes.buffer])
      window.playbackReady = true
    }
    document.querySelector('button')!.onclick = () => {
      const start = performance.now()
      const tick = () => {
        const time = 100 + performance.now() - start
        if (time < 2550) { window.sampleVideo(time, true); requestAnimationFrame(tick) }
        else { window.sampleVideo(2550, true); window.playbackFinished = true }
      }
      tick()
    }
    iframe.srcdoc = srcdoc; document.body.appendChild(iframe)
  }, { session: identity.session, srcdoc, sample, base64, index })
  await page.waitForFunction(() => window.playbackReady)
  return page.frames().find(f => f.parentFrame() === page.mainFrame())!
}

const readPixel = (child: Frame) => child.locator('video').evaluate((v: HTMLVideoElement) => {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.drawImage(v, 0, 0, 1, 1)
  return [...ctx.getImageData(0, 0, 1, 1).data]
})

describe.each([{ name: 'Chromium', engine: chromium }, { name: 'WebKit', engine: webkit }])('$name native Canvas playback', ({ engine }) => {
  let browser: Browser
  beforeAll(async () => { browser = await engine.launch(engine === chromium ? { args: ['--autoplay-policy=document-user-activation-required'] } : {}) })
  afterAll(async () => { await browser?.close() })

  it('plays portrait H.264 in an opaque frame, holds the end, follows loop, scrub and clip exit', async () => {
    // Abort all network instead of emulating a disconnected NIC: WebKit's offline emulation breaks even blob: media.
    const page = await browser.newPage(), requests: string[] = []
    try {
      await page.route(/^https?:/, route => { requests.push(route.request().url()); return route.abort() })
      const child = await mount(page)
      await page.waitForFunction(() => window.mediaDecoded) // Ready to play; do not measure decoder startup as dropped frames.
      await page.getByRole('button', { name: 'Play' }).click() // Start solely from the parent, as in the editor.
      // Entering the child via automation grants user activation. Inspect only after the parent finishes normal play.
      await page.waitForFunction(() => window.playbackFinished, undefined, { timeout: 6000 })
      const playback = await child.locator('video').evaluate((v: HTMLVideoElement) => ({
        ...window.videoEvidence, decoded: v.getVideoPlaybackQuality().totalVideoFrames,
        width: v.videoWidth, height: v.videoHeight, time: v.currentTime, paused: v.paused,
      }))
      expect(playback).toMatchObject({ starts: 1, width: 48, height: 80, time: 2, paused: true }) // Holds the source end.
      // WebKit throttles callbacks in cross-origin frames under load. Count native decoder frames, not JS callbacks per second.
      expect(playback.decoded).toBeGreaterThan(12)
      expect(playback.presented).toBeGreaterThan(1)
      expect(new Set(playback.frames).size).toBeGreaterThan(1)
      expect(playback.seeks).toBeLessThanOrEqual(4)
      if (engine === chromium) expect(playback.startedMuted).toBe(true) // No autoplay permission override in the opaque renderer.
      await child.locator('[data-cv-fallback]').waitFor({ state: 'hidden' })
      expect((await readPixel(child))[2]).toBeGreaterThan(220)
      await page.evaluate(() => window.sampleVideo(150, true)) // Loop/discontinuous sample → target = 0.30 s, play again.
      await child.waitForFunction(() => { const v = document.querySelector('video')!; return !v.paused && !v.seeking && v.currentTime < .8 })
      expect((await readPixel(child))[0]).toBeGreaterThan(220)
      await page.evaluate(() => window.sampleVideo(1230, false)) // Scrub → 1.38 s, precisely paused/muted.
      await child.waitForFunction(() => { const v = document.querySelector('video')!; return v.paused && v.muted && !v.seeking && Math.abs(v.currentTime - 1.38) < .01 })
      await page.evaluate(() => window.sampleVideo(3200, true))
      await child.waitForFunction(() => { const v = document.querySelector('video')!; return v.paused && v.muted && !v.offsetWidth })
      expect(requests).toEqual([])
    } finally { await page.close() }
  }, 20_000)

  it('keeps only the video icon visible when the bytes cannot be decoded', async () => {
    const page = await browser.newPage()
    try {
      await page.route(/^https?:/, route => route.abort())
      const child = await mount(page, true)
      await child.waitForFunction(() => !!document.querySelector('video')!.error, undefined, { timeout: 5000 })
      const placeholder = child.getByRole('img', { name: 'Video placeholder' })
      expect(await placeholder.innerText()).toBe('')
      expect(await placeholder.locator('svg').isVisible()).toBe(true)
    } finally { await page.close() }
  }, 12_000)
})