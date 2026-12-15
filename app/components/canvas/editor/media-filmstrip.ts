import { filmstripCamera, type FilmstripSample } from '@/lib/canvas/filmstrip'
import type { CanvasLayer } from '@/lib/canvas/model-types'

export const filmstripTileHeight = 64
const maxPixels = 4096 * 4096

function waitFor(target: EventTarget, events: readonly string[], ready: () => boolean, signal: AbortSignal) {
  return new Promise<void>((resolve,reject)=>{
    function cleanup() {
      for (const event of events) target.removeEventListener(event,check)
      target.removeEventListener('error',fail); signal.removeEventListener('abort',fail)
    }
    function check() { if (ready()) { cleanup(); resolve() } }
    function fail() { cleanup(); reject(new Error('Media preview unavailable.')) }
    if (signal.aborted) { fail(); return }
    for (const event of events) target.addEventListener(event,check)
    target.addEventListener('error',fail); signal.addEventListener('abort',fail,{once:true}); check()
  })
}

/** One paused decoder per visible clip. Only authorized, validated blob URLs
 * from the timeline media reader enter this path; never an authored URL. */
export async function paintMediaFilmstrip(canvas: HTMLCanvasElement, kind: CanvasLayer['kind'], fitMode: string | undefined, url: string,
  samples: readonly FilmstripSample[], cancel: AbortSignal, painted: () => void) {
  const ctx = canvas.getContext('2d')
  if (!ctx || !samples.length || cancel.aborted || !url.startsWith('blob:')) return
  const signal = AbortSignal.any([cancel,AbortSignal.timeout(8000)])
  const camera = filmstripCamera(samples), tw = canvas.width/samples.length, th = canvas.height
  const scale = Math.min(tw/camera.w,th/camera.h)
  const video = kind === 'video' ? document.createElement('video') : null
  const image = video ? null : new Image()
  try {
    if (video) {
      video.muted = true; video.playsInline = true; video.preload = 'auto'; video.src = url
      await waitFor(video,['loadedmetadata'],()=>video.readyState >= 1,signal)
    } else if (image) {
      image.src = url
      await waitFor(image,['load'],()=>image.complete && image.naturalWidth > 0,signal)
    }
    const w = video?.videoWidth ?? image?.naturalWidth ?? 0, h = video?.videoHeight ?? image?.naturalHeight ?? 0
    if (!w || !h || w*h > maxPixels) return
    ctx.clearRect(0,0,canvas.width,canvas.height)
    for (const [index,{pose}] of samples.entries()) {
      if (signal.aborted) break
      if (video) {
        const time = Number.isFinite(video.duration) ? Math.min(pose.mediaSeconds,Math.max(0,video.duration-0.001)) : pose.mediaSeconds
        if (Math.abs(video.currentTime-time) > .0005) video.currentTime = time
        await waitFor(video,['loadeddata','seeked'],()=>!video.seeking && video.readyState >= 2,signal)
      }
      if (signal.aborted) break
      const x = index*tw
      ctx.save()
      ctx.beginPath(); ctx.rect(x,0,tw,th); ctx.clip()
      ctx.translate(x+(tw-camera.w*scale)/2, (th-camera.h*scale)/2)
      ctx.scale(scale,scale)
      ctx.translate(pose.x-camera.x+pose.w/2, pose.y-camera.y+pose.h/2)
      ctx.rotate(pose.rotate%360*Math.PI/180);ctx.scale(pose.scale,pose.scale)
      ctx.beginPath(); ctx.rect(-pose.w/2,-pose.h/2,pose.w,pose.h);ctx.clip()
      const fit=(fitMode==='cover'?Math.max:Math.min)(pose.w/w,pose.h/h)
      ctx.globalAlpha=pose.opacity
      ctx.drawImage((video ?? image)!, -w*fit/2,-h*fit/2,w*fit,h*fit)
      ctx.restore()
      if (index > 0) {ctx.fillStyle='#20232b66';ctx.fillRect(x,0,1,th)}
      if (index === 0) painted()
    }
  } catch { /* Keep any decoded tiles; the type artwork remains when no tile decoded. */ }
  finally {
    if (video) { video.removeAttribute('src'); video.load() }
    image?.removeAttribute('src')
  }
}