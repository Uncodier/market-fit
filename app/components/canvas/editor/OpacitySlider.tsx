import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from 'react'
import css from './canvas-inspector.module.css'
import fields from './canvas-fields.module.css'

export function OpacitySlider({ value, disabled, onCommit }: { value: number; disabled: boolean; onCommit: (value: number, origin: HTMLInputElement) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<{ base: number; value: number } | null>(null)
  const percent = !disabled && draft?.base === value ? draft.value : Math.round(value * 100)
  const commit = useEffectEvent((input: HTMLInputElement) => {
    const next = input.valueAsNumber
    setDraft(null)
    if (!disabled && next !== Math.round(value * 100)) onCommit(next / 100, input)
  })
  useEffect(() => {
    const input = ref.current
    if (!input) return
    // The native change event commits once on pointer release (unlike React's onChange).
    const change = () => commit(input)
    input.addEventListener('change', change)
    return () => input.removeEventListener('change', change)
  }, [])
  return <div className={css.opacity}>
    <input ref={ref} type="range" min={0} max={100} value={percent} disabled={disabled} aria-label="Opacity slider" aria-valuetext={`${percent}%`}
      className={fields.range} style={{'--range-progress':`${percent}%`} as CSSProperties}
      onChange={e => setDraft({ base: value, value: e.currentTarget.valueAsNumber })} onPointerCancel={() => setDraft(null)} />
  </div>
}