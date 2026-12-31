import { useRef, useState, type ReactNode } from 'react'
import { Button } from '@/app/components/ui/button'
import { Brain, Plus } from '@/app/components/ui/icons'
import { Popover, PopoverContent, PopoverTrigger } from '@/app/components/ui/popover'
import { Slider } from '@/app/components/ui/slider'
import { effortLevels } from '@/lib/robots/ask-effort'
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

export function EffortSelector({ effort, disabled }: { effort: AskEffort; disabled: boolean }) {
  const text = useComposerLabels()
  const [preview, setPreview] = useState<number>()
  const dragging = useRef(false)
  const current = effortLevels.indexOf(effort.value)
  const selected = preview ?? current
  const unavailable = effort.supported === false
  const label = `${text('effort')}: ${text(unavailable ? 'unsupported' : effort.value)}`
  const locked = disabled || effort.saving
  function clearPreview() { dragging.current = false; setPreview(undefined) }
  return <Popover onOpenChange={clearPreview}>
    <PopoverTrigger asChild>
      <Button type="button" variant="ghost" size="icon" className={cn('size-9', unavailable && 'text-muted-foreground', effort.failed && 'text-destructive')}
        title={label} aria-label={label}>
        <Brain aria-hidden />
      </Button>
    </PopoverTrigger>
    <PopoverContent side="top" sideOffset={8} className={panel} aria-label={text('effort')}>
      <p className="text-sm font-medium">{text('effort')}</p>
      {!unavailable && <>
        <div className="mx-4 mb-2 mt-5">
          <Slider min={0} max={2} step={1} value={[selected]} disabled={locked}
            thumbLabel={text('effort')} thumbValueText={text(effortLevels[selected])}
            onPointerDown={() => { dragging.current = true }}
            onValueChange={([index]) => { if (dragging.current) setPreview(index) }}
            onPointerCancel={clearPreview} onPointerUp={clearPreview}
            onValueCommit={([index]) => { clearPreview(); effort.commit(effortLevels[index]) }} />
        </div>
        <div className="flex justify-between gap-1">
          {effortLevels.map((level, index) => <Button type="button" key={level} variant="ghost" size="sm"
            aria-pressed={index === selected} disabled={locked} className="min-w-0 px-2 text-xs aria-pressed:bg-accent aria-pressed:font-semibold"
            onClick={() => { clearPreview(); effort.commit(level) }}>{text(level)}</Button>)}
        </div>
      </>}
      <p role="status" className="mt-2 text-xs text-muted-foreground">
        {unavailable ? text('unsupported') : effort.saving ? text('saving') : <>
          <span className="block mb-1">{text(`hint.${effortLevels[selected]}`)}</span>
          {text('cost')}
        </>}
      </p>
    </PopoverContent>
  </Popover>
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