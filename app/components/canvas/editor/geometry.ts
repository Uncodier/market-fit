import type { CanvasGeometry } from '@/lib/canvas/model-types'
import { clamp } from './clock'

export type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
const round = (v: number) => Math.round(v * 100) / 100
const shifted = (value: number, delta: number) => delta === 0 ? value : round(value + delta)

export function captureStagePointer(target:HTMLElement,board:HTMLElement,logicalWidth:number,id:number,x:number,y:number) {
  const width=board.getBoundingClientRect().width
  if(!width)return null
  target.setPointerCapture(id)
  // The client rect includes the editor zoom and any transform applied by the hosting graph.
  const ratio=logicalWidth/width
  return (clientX:number,clientY:number)=>({dx:(clientX-x)*ratio,dy:(clientY-y)*ratio})
}
/** Resize in local axes and keep the opposite edge fixed in stage coordinates. */
export function dragGeometry(g: CanvasGeometry, handle: Handle, dx: number, dy: number, keepAspect: boolean) {
  if (handle === 'move') return { ...g, x: shifted(g.x,dx), y: shifted(g.y,dy) }
  const theta = g.rotate * Math.PI / 180, c = Math.cos(theta), s = Math.sin(theta)
  const ux = c * dx + s * dy, uy = -s * dx + c * dy
  const horizontal = handle.includes('w') ? -1 : Number(handle.includes('e'))
  const vertical = handle.includes('n') ? -1 : Number(handle.includes('s'))
  let w = horizontal ? Math.max(1, g.w + horizontal * ux) : g.w, h = vertical ? Math.max(1, g.h + vertical * uy) : g.h
  if (horizontal && vertical && keepAspect) {
    const ratio = Math.max(1/g.w, 1/g.h, Math.abs(w/g.w - 1) >= Math.abs(h/g.h - 1) ? w/g.w : h/g.h)
    w = g.w * ratio; h = g.h * ratio
  }
  const hx = horizontal * (w-g.w)/2, hy = vertical * (h-g.h)/2
  return { ...g, x: shifted(g.x,(g.w-w)/2 + c*hx - s*hy), y: shifted(g.y,(g.h-h)/2 + s*hx + c*hy), w:w===g.w?w:round(w),h:h===g.h?h:round(h) }
}

export function dragClip(start: number, end: number, duration: number, dxMs: number, part: 'clip'|'in'|'out') {
  const d = Math.round(dxMs)
  if (part === 'in') return { inMs:clamp(start+d,0,end-1),outMs:end }
  if (part === 'out') return { inMs:start,outMs:clamp(end+d,start+1,duration) }
  const shift = clamp(d,-start,duration-end); return { inMs:start+shift,outMs:end+shift }
}