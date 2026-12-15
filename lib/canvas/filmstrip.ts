import type { CanvasLayer } from './model-types'
import { sampleCanvasLayer } from './runtime'

export const filmstripTileWidth = 96
export const filmstripMaxTiles = 16
export type FilmstripSample = { time: number; pose: ReturnType<typeof sampleCanvasLayer> }
export type FilmstripCamera = { x: number; y: number; w: number; h: number }

export function filmstripTileCount(width: number) {
  return Math.min(filmstripMaxTiles,Math.max(1,Math.ceil(width/filmstripTileWidth)))
}

/** Keep samples within their time slices. Video keeps its source endpoints;
 * where possible, a key pose shows a change that a regular sample could miss. */
export function filmstripSamples(layer: CanvasLayer, count: number): FilmstripSample[] {
  const span = layer.outMs-layer.inMs
  if (!Number.isSafeInteger(span) || span < 1) return []
  const size = Math.min(span,filmstripMaxTiles,Math.max(1,Math.floor(count)))
  return Array.from({length:size},(_,index)=>{
    const start = Math.floor(index*span/size), end = Math.floor((index+1)*span/size)
    const center = Math.floor((start+end-1)/2)
    let local = size === 1 && layer.kind !== 'video' ? center : index === 0 ? start : index === size-1 ? end-1 : center
    if (size > 1 && (layer.kind !== 'video' || index > 0 && index < size-1)) {
      let nearest = Infinity
      for (const { t } of layer.keys) {
        if (t > 0 && t >= start && t < end && Math.abs(t-center) < nearest) {
          local = t; nearest = Math.abs(t-center)
        }
      }
    }
    const time = layer.inMs+local
    return { time, pose:sampleCanvasLayer(layer,time) }
  })
}

/** Use one framing for every tile. Re-centering each pose would hide motion. */
export function filmstripCamera(samples: readonly FilmstripSample[]): FilmstripCamera {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const { pose:p } of samples) {
    const angle = p.rotate % 360 * Math.PI / 180
    const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle))
    const halfW = (c*p.w+s*p.h)*p.scale/2, halfH = (s*p.w+c*p.h)*p.scale/2
    const x = p.x+p.w/2, y = p.y+p.h/2
    left = Math.min(left,x-halfW); right = Math.max(right,x+halfW)
    top = Math.min(top,y-halfH); bottom = Math.max(bottom,y+halfH)
  }
  if (!samples.length) return {x:0,y:0,w:1,h:1}
  return {x:left,y:top,w:Math.max(1,right-left),h:Math.max(1,bottom-top)}
}