import { useId, type CSSProperties, type PointerEvent } from 'react'
import { toHex, type HSV } from './inspector-hsv'
import css from './inspector-color.module.css'
import fields from './canvas-fields.module.css'

const clamp = (value: number) => Math.min(1, Math.max(0, value))

export function InspectorColorArea({ color, alpha, onColor, onAlpha }: {
  color: HSV; alpha: number; onColor: (value: HSV) => void; onAlpha: (value: number) => void
}) {
  const hint = useId()
  function pick(e: PointerEvent<HTMLDivElement>) {
    const bounds = e.currentTarget.getBoundingClientRect()
    if (bounds.width > 0 && bounds.height > 0) onColor({ ...color,
      s: clamp((e.clientX-bounds.x)/bounds.width), v: 1-clamp((e.clientY-bounds.y)/bounds.height) })
  }
  const hex = toHex(color)
  const gradient = { '--alpha-color': hex } as CSSProperties
  return <div className={css.colorControls}>
    <span id={hint} className="sr-only">Use Left and Right for saturation and Up and Down for brightness.</span>
    <div role="group" tabIndex={0} className={css.colorArea} aria-label="Color saturation and brightness"
      aria-describedby={hint}
      style={{backgroundColor:`hsl(${color.h} 100% 50%)`}}
      onPointerDown={e=>{if(e.button!==0||!e.isPrimary)return; e.currentTarget.setPointerCapture(e.pointerId); pick(e)}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))pick(e)}}
      onKeyDown={e=>{
        const n=e.shiftKey?.1:.01
        switch(e.key){
        case 'ArrowLeft': onColor({...color,s:clamp(color.s-n)}); break
        case 'ArrowRight': onColor({...color,s:clamp(color.s+n)}); break
        case 'ArrowDown': onColor({...color,v:clamp(color.v-n)}); break
        case 'ArrowUp': onColor({...color,v:clamp(color.v+n)}); break
        default: return
        }
        e.preventDefault()
      }}>
      <span className={css.colorPoint} style={{left:`${color.s*100}%`,top:`${(1-color.v)*100}%`,backgroundColor:hex}}/>
    </div>
    <input type="range" min={0} max={360} value={Math.round(color.h)} aria-label="Hue" aria-valuetext={`${Math.round(color.h)} degrees`}
      className={`${fields.range} ${css.hue}`} style={{'--color-thumb':`hsl(${color.h} 100% 50%)`} as CSSProperties}
      onChange={e=>onColor({...color,h:e.currentTarget.valueAsNumber})}/>
    <input type="range" min={0} max={100} value={alpha} aria-label="Color opacity" aria-valuetext={`${alpha}%`}
      className={`${fields.range} ${css.alpha}`} style={gradient} onChange={e=>onAlpha(e.currentTarget.valueAsNumber/100)}/>
  </div>
}