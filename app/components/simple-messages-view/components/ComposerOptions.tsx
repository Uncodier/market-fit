import { useCallback, useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Button } from '@/app/components/ui/button'
import { Brain, Plus } from '@/app/components/ui/icons'
import { Popover, PopoverContent, PopoverTrigger } from '@/app/components/ui/popover'
import { Slider } from '@/app/components/ui/slider'
import { basicEfforts, effortLevels as levels, effortName } from '@/lib/robots/ask-effort'
import { cn } from '@/lib/utils'
import type { AskEffort } from '../hooks/use-ask-effort'
import { useLocalization } from '@/app/context/LocalizationContext'
import en from '@/app/context/locales/chat/en.json'
import styles from './composer-toolbar.module.css'

export function useComposerLabels() {
  const { t } = useLocalization()
  return (name: string) => {
    const key = `chat.composer.${name}` as keyof typeof en
    const translated = t(key)
    return translated && translated !== key ? translated : en[key]
  }
}

const panel = 'max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-xl'
const dragThreshold = 6
const hoverCloseDelay = 160

export function EffortSelector({ effort, disabled }: { effort: AskEffort; disabled: boolean }) {
  const text = useComposerLabels()
  const detailsId = useId()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const slider = useRef<HTMLSpanElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const press = useRef<{ id: number; x: number; y: number; wasOpen: boolean } | null>(null)
  const dragging = useRef(false)
  const [mode, setMode] = useState<'hover' | 'pinned' | null>(null)
  const [preview, setPreview] = useState<number>()
  const open = mode !== null
  const fixed = effort.brain === false
  const limit = fixed ? basicEfforts.length : levels.length
  const current = levels.indexOf(effort.value)
  const selected = preview ?? current
  const unavailable = effort.supported === false
  const model = (index: number) => index < 5 ? 'GPT-6.2 Sol' : 'GPT-6.3 Astra'
  const describe = (index: number) => {
    const name = text(effortName(levels[index]))
    if (fixed && index < limit) return `${index + 1} · ${name}`
    return `${index + 1} · ${model(index)} · ${name}`
  }
  const label = `${text('effort')}: ${unavailable ? text('unsupported') : describe(current)}`
  const clearPreview = useCallback(() => { dragging.current = false; setPreview(undefined) }, [])
  const close = useCallback(() => {
    clearTimeout(closeTimer.current)
    press.current = null
    clearPreview()
    setMode(null)
  }, [clearPreview])
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (mode === 'pinned' || root.current?.contains(document.activeElement)) button.current?.focus()
      close()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      clearTimeout(closeTimer.current)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open, mode, close])
  function enter() {
    clearTimeout(closeTimer.current)
    if (!open) setMode('hover')
  }
  function leave() {
    clearTimeout(closeTimer.current)
    if (mode === 'hover' && !press.current && !dragging.current) closeTimer.current = setTimeout(close, hoverCloseDelay)
  }
  function levelAt(event: PointerEvent<HTMLButtonElement>) {
    const start = press.current
    if (!start || disabled || unavailable || Math.hypot(event.clientX - start.x, event.clientY - start.y) < dragThreshold) return
    const track = slider.current?.getBoundingClientRect()
    if (!track?.width) return
    const fraction = (event.clientX - track.left) / track.width
    return Math.round(Math.max(0, Math.min(1, fraction)) * (limit - 1))
  }
  function cancelPress(event: PointerEvent<HTMLButtonElement>) {
    if (press.current?.id === event.pointerId) close()
  }
  return <div ref={root} className={styles.brain} data-brain data-open={open} data-astra={!fixed && selected >= 5}
    data-unavailable={unavailable}
    onMouseEnter={enter} onMouseLeave={leave} onKeyDown={event => {
      if (open && event.key !== 'Escape') setMode('pinned')
    }}>
    <Button ref={button} type="button" variant="ghost" size="icon" data-toolbar-icon-action="off"
      className={cn('size-9 touch-none', unavailable && 'text-muted-foreground', effort.failed && 'text-destructive')}
      aria-label={label} aria-expanded={open} aria-controls={open ? detailsId : undefined}
      onClick={event => {
        // Mouse and touch gestures already toggle on release.
        if (event.detail > 0) return
        if (mode === 'pinned') close()
        else setMode('pinned')
      }}
      onPointerDown={event => {
        if (event.button !== 0 || event.isPrimary === false || press.current) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        clearTimeout(closeTimer.current)
        press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, wasOpen: mode === 'pinned' }
        setMode('pinned')
      }}
      onPointerMove={event => {
        if (press.current?.id === event.pointerId) setPreview(levelAt(event))
      }}
      onPointerUp={event => {
        const start = press.current
        if (!start || start.id !== event.pointerId) return
        const index = levelAt(event)
        press.current = null
        clearPreview()
        if (index !== undefined || start.wasOpen) close()
        if (index !== undefined) effort.commit(levels[index])
      }}
      onPointerCancel={cancelPress} onLostPointerCapture={cancelPress}>
      <Brain aria-hidden />
    </Button>
    <div id={detailsId} className={styles.brainBody} data-brain-body hidden={!open}>
      {unavailable ? <span className="text-xs leading-tight">{text('unsupported')}</span> : <>
        <div className={styles.brainScale} data-brain-scale>
          <Slider ref={slider} min={1} max={limit} step={1} value={[selected + 1]} disabled={disabled || !open}
            thumbLabel={text('effort')} thumbValueText={describe(selected)}
            onPointerDown={() => { dragging.current = true }}
            onValueChange={([level]) => { if (dragging.current) setPreview(level - 1) }}
            onPointerCancel={clearPreview} onPointerUp={clearPreview}
            onValueCommit={([level]) => { clearPreview(); effort.commit(levels[level - 1]) }} />
        </div>
        <div className={styles.brainValue} data-brain-value title={fixed ? text('fixedModel') : text('cost')}>
          <span>{fixed ? 'OpenRouter' : model(selected)}</span>
          <strong>{text(effortName(levels[selected]))}</strong>
        </div>
        <span className="sr-only">{text(`hint.${effortName(levels[selected])}`)}</span>
      </>}
    </div>
  </div>
}

export function ComposerOptions({ children, count, summary, compact, disabled }: {
  children: ReactNode; count: number; summary: string; compact?: boolean; disabled?: boolean
}) {
  const text = useComposerLabels()
  const content = useRef<HTMLDivElement>(null)
  const label = text('tools') + (summary ? `: ${summary}` : '')
  return <Popover>
    <PopoverTrigger asChild>
      <Button type="button" variant="ghost" size="icon" disabled={disabled} title={label} aria-label={label}
        className={cn('relative size-9', compact && 'text-muted-foreground')}>
        <Plus aria-hidden />
        {count > 0 && <span aria-hidden className="absolute -right-1 -top-1 rounded-full bg-secondary px-1 text-[10px] tabular-nums">{count}</span>}
      </Button>
    </PopoverTrigger>
    <PopoverContent side="top" align={compact ? 'end' : 'start'} sideOffset={8} ref={content} aria-label={text('tools')}
      className={cn(panel, styles.options, 'z-[999999] grid gap-1 p-2')}
      onEscapeKeyDown={event => {
        // The inline skill picker owns its first Escape.
        if (content.current?.querySelector('[data-composer-tool][aria-expanded="true"]')) event.preventDefault()
      }}>
      {children}
    </PopoverContent>
  </Popover>
}