import { useRef, useState, useSyncExternalStore } from 'react'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Palette, X } from '@/app/components/ui/icons'
import { Popover, PopoverTrigger } from '@/app/components/ui/popover'
import { Dialog, DialogDescription, DialogForm, DialogTitle, DialogTrigger } from '@/app/components/ui/dialog'
import { cssDeclaration } from '@/lib/canvas/render-style'
import { DraftField } from './controls'
import { CanvasField } from './CanvasField'
import { CanvasDialogContent, CanvasOverlayButton, CanvasPopoverContent } from './CanvasOverlay'
import { InspectorColorArea } from './InspectorColorArea'
import { colorByte, toHex, toHSV, type HSV } from './inspector-hsv'
import type { CanvasDraftSession } from './draft-session'
import css from './inspector-color.module.css'

const presets = [
  ['White', '#ffffff'], ['Ink', '#111827'], ['Violet', '#bc93fb'], ['Amber', '#f7b767'],
  ['Coral', '#f87171'], ['Sky', '#38bdf8'], ['Mint', '#34d399'], ['Transparent', 'transparent'],
] as const
const validColor = (value: string) => cssDeclaration('color', value) &&
  (typeof CSS === 'undefined' || !CSS.supports || CSS.supports('color', value))
const previewColor = (value: string) => validColor(value) ? value : 'transparent'
const narrow = '(max-width: 639px)'
const narrowScreen = () => typeof window.matchMedia === 'function' && window.matchMedia(narrow).matches
function subscribeScreen(callback: () => void) {
  const media = window.matchMedia?.(narrow)
  media?.addEventListener('change', callback)
  return () => media?.removeEventListener('change', callback)
}

function readChannels(sample: HTMLElement) {
  const color = getComputedStyle(sample).backgroundColor
  const rgb = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(color)
  return rgb ? { hex: `#${rgb.slice(1, 4).map(n => colorByte(Number(n)/255)).join('')}`, alpha: Number(rgb[4] ?? 1) }
    : { hex: '#000000', alpha: 1 }
}

type Channels = ReturnType<typeof readChannels>
type Props = { label: string; displayLabel?: string; value: string; session: CanvasDraftSession; disabled: boolean; onCommit: (value: string) => void }

export function InspectorColorField({ label, displayLabel, value, session, disabled, onCommit }: Props) {
  const swatch = useRef<HTMLSpanElement>(null)
  const [opening, setOpening] = useState<{ value: string; channels: Channels } | null>(null)
  const mobile = useSyncExternalStore(subscribeScreen, narrowScreen, () => false)
  const open = !disabled && opening?.value === value
  const title = `Edit ${label.toLowerCase()}`
  function commit(next: string) {
    const color = next.trim()
    if (!validColor(color)) throw new Error('Enter a solid color such as #7c3aed, rgb(124, 58, 237), or transparent.')
    if (color !== value) onCommit(color)
  }
  function onOpenChange(next: boolean) {
    if (!next) { setOpening(null); return }
    if (!disabled && swatch.current) setOpening({ value, channels: readChannels(swatch.current) })
  }
  const trigger = <Button type="button" variant="ghost" size="icon"
    className={css.trigger} data-canvas-control-action aria-label={title} title={title} disabled={disabled}>
    <span className={css.checker}><span ref={swatch} className={css.paint} style={{ backgroundColor: previewColor(value) }} /></span>
  </Button>
  const body = open && <ColorPanel label={label} title={title} value={value} channels={opening.channels} mobile={mobile}
    onCancel={() => setOpening(null)} onApply={next => { commit(next); setOpening(null) }} />
  return <DraftField session={session} label={label} displayLabel={displayLabel} value={value} property onCommit={commit} className={css.colorText} before={mobile
    ? <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      {open && <CanvasDialogContent showClose={false} flush className={css.dialog} onOpenAutoFocus={focusPanel}>{body}</CanvasDialogContent>}
    </Dialog>
    : <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      {open && <CanvasPopoverContent side="left" align="start" sideOffset={12} aria-label={title} className={css.colorPopover} onOpenAutoFocus={focusPanel}
        onEscapeKeyDown={e => { e.preventDefault(); e.stopPropagation(); setOpening(null) }}>{body}</CanvasPopoverContent>}
    </Popover>} />
}

function focusPanel(event: Event) {
  if (!(event.target instanceof Element)) return
  const heading = event.target.querySelector<HTMLElement>('[data-color-heading]')
  if (heading) { event.preventDefault(); heading.focus({preventScroll:true}) }
}

function ColorPanel({ label, title, value, channels: initial, onCancel, onApply, mobile }: {
  label: string; title: string; value: string; channels: Channels; mobile: boolean; onCancel: () => void; onApply: (value: string) => void
}) {
  const [draft, setDraft] = useState(value), [error, setError] = useState('')
  const sample = useRef<HTMLSpanElement>(null)
  const [color, setColorModel] = useState(() => toHSV(initial.hex)), [opacity, setOpacity] = useState(initial.alpha)
  const [alphaDraft, setAlphaDraft] = useState<string | null>(null)
  function setColor(next: string) {
    setDraft(next); setError(''); setAlphaDraft(null)
    if (sample.current && validColor(next.trim())) {
      sample.current.style.backgroundColor = next.trim()
      const channels = readChannels(sample.current)
      setColorModel(toHSV(channels.hex)); setOpacity(channels.alpha)
    }
  }
  function setVisual(next: HSV, alpha: number) {
    const hex = toHex(next)
    setColorModel(next); setOpacity(alpha); setDraft(alpha === 1 ? hex : `${hex}${colorByte(alpha)}`); setError(''); setAlphaDraft(null)
  }
  const Container = mobile ? DialogForm : 'form'
  const alpha = Math.round(opacity * 100)
  return <Container className={css.form} onSubmit={e => {
    e.preventDefault()
    try { onApply(draft) } catch (err) { setError(err instanceof Error ? err.message : 'Could not apply this color.') }
  }}>
    <header className={css.header}>
      <div className={css.heading}><Palette size={16} strokeWidth={1.5} />{mobile
        ? <DialogTitle tabIndex={-1} data-color-heading>{title}</DialogTitle>
        : <h4 tabIndex={-1} data-color-heading>{label}</h4>}</div>
      {mobile && <DialogDescription className="sr-only">Choose a solid color and adjust its opacity.</DialogDescription>}
      <button type="button" aria-label="Close color editor" className={css.close} onClick={onCancel}><X size={15} strokeWidth={1.5} /></button>
    </header>
    <div className={css.body}>
      <InspectorColorArea color={color} alpha={alpha} onColor={next=>setVisual(next, draft.trim().toLowerCase() === 'transparent' ? 1 : opacity)}
        onAlpha={next=>setVisual(color,next)} />
      <div className={css.colorValues}>
        <CanvasField label="Color value" error={error} before={<span className={css.valueChip} aria-hidden="true">
          <span className={css.checker}><span ref={sample} className={css.paint} style={{backgroundColor:previewColor(draft.trim())}}/></span>
        </span>}>
          {control => <Input {...control} className={css.colorText} value={draft} spellCheck={false}
            autoComplete="off" autoCapitalize="off" onChange={e => setColor(e.currentTarget.value)} />}
        </CanvasField>
        <CanvasField label="Alpha" after="%">{control => <Input {...control} className={css.alphaValue} type="number" min={0} max={100}
          value={alphaDraft ?? alpha} onBlur={()=>setAlphaDraft(null)} onChange={e=>{
            const {value, valueAsNumber}=e.currentTarget
            if(Number.isFinite(valueAsNumber))setVisual(color,Math.max(0,Math.min(100,valueAsNumber))/100)
            setAlphaDraft(value)
          }} />}</CanvasField>
      </div>
      <div role="group" aria-label="Color presets" className={css.presets}>
        {presets.map(([name, color]) => <button type="button" key={name} title={name}
          className={css.preset} aria-label={name} aria-pressed={draft.toLowerCase() === color} onClick={() => setColor(color)}>
          <span className={css.checker}><span className={css.paint} style={{ backgroundColor: color }} /></span>
        </button>)}
      </div>
    </div>
    <footer className={css.footer}>
      <CanvasOverlayButton type="button" variant="ghost" onClick={onCancel}>Cancel</CanvasOverlayButton>
      <CanvasOverlayButton type="submit">Apply color</CanvasOverlayButton>
    </footer>
  </Container>
}