'use client'

import { useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/app/components/ui/button'
import { Bot, X } from '@/app/components/ui/icons'
import { OPEN_SCREEN_ASSISTANT } from './help-event'
import { cn } from '@/lib/utils'
import { useAssistantBounds } from './use-assistant-bounds'
import { WorkspaceAssistantContext } from './workspace-assistant-context'
import { paneControlClassName } from './pane-control-styles'

const hostMinimum = 640, railMinimum = 320

export type AssistantLayoutOptions = {
  children: ReactNode; local?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void
  hideToggle?: boolean; defaultPaired?: boolean
  fill?: boolean; paneClassName?: string
}

/** Presentation only. Neither a visible pane nor its identity grants access to a conversation. */
export function AssistantLayout({ children, paneKey: key, body, local = false, open, onOpenChange, hideToggle, defaultPaired, fill, workspace, paneClassName }: AssistantLayoutOptions & {
  paneKey: string | null; body: ReactNode; workspace?: { sidebarWidth: number }
}) {
  const [choice, setChoice] = useState<{ key: string; opened: boolean } | null>(null)
  const [visited, setVisited] = useState<string | null>(null)
  const [preferred, setPreferred] = useState(368)
  const root = useRef<HTMLDivElement>(null), pane = useRef<HTMLElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const invoker = useRef<HTMLElement | null>(null), restoreFor = useRef<string | null>(null)
  const drag = useRef<{ id: number; x: number; width: number } | null>(null)
  const id = useId()
  const { closeGeneral, editorHelpRequested } = useContext(WorkspaceAssistantContext) ?? {}
  // Carry an explicit Help click through editor hydration, including on a narrow viewport.
  const inheritOpen = !!key && !local && !workspace && editorHelpRequested
  const active = !!key && (open ?? (inheritOpen || (choice?.key === key && choice.opened)))
  if (key && inheritOpen && !(choice?.key === key && choice.opened)) setChoice({ key, opened: true })
  else if (choice && choice.key !== key) setChoice(null)
  if (active && key !== visited) setVisited(key)
  else if (visited && key !== visited) setVisited(null)
  const bounds = useAssistantBounds(root, active, local)
  const width = bounds.width - (workspace?.sidebarWidth ?? 0), height = bounds.height
  const overlay = width < hostMinimum + railMinimum + 4
  const max = Math.max(railMinimum, Math.min(520, width - hostMinimum - 4)), railWidth = Math.min(max, Math.max(preferred, railMinimum))
  const general = !!workspace
  const closeLabel = general ? 'Close help' : 'Close assistant'
  const layoutMode = !overlay ? 'paired' : general ? 'single' : 'overlay'
  const chromeInset = workspace && 'mt-[var(--topbar-height)]'
  const paneSize = !overlay ? { width: railWidth } : workspace ? { marginLeft: workspace.sidebarWidth } : undefined

  useLayoutEffect(() => {
    if (local || general || !key) return
    // A screen binding may become available after general Help was opened (e.g. choosing an asset).
    closeGeneral?.()
    const handleHelp = (event: Event) => {
      event.preventDefault()
      const source = (event as CustomEvent<HTMLElement>).detail
      invoker.current = source
      setChoice({ key, opened: true })
      onOpenChange?.(true)
      pane.current?.focus({ preventScroll: true })
    }
    window.addEventListener(OPEN_SCREEN_ASSISTANT, handleHelp)
    return () => window.removeEventListener(OPEN_SCREEN_ASSISTANT, handleHelp)
  }, [key, local, general, onOpenChange, closeGeneral])

  // Decide once per available binding, from the actual host (not the viewport).
  // Narrow hosts never start with an overlay covering the editor.
  useLayoutEffect(() => {
    if (!defaultPaired || !key || choice || open !== undefined || !root.current) return
    const measured = root.current.getBoundingClientRect().width
    setChoice({ key, opened: measured >= hostMinimum + railMinimum + 4 })
  }, [defaultPaired, key, choice, open])
  useLayoutEffect(() => {
    if (!active) {
      if (key && restoreFor.current === key) {
        const target = general ? document.querySelector<HTMLElement>('[data-assistant-help]') : invoker.current
        if (target?.isConnected && target !== document.body) target.focus({ preventScroll: true })
        else (trigger.current ?? document.querySelector<HTMLElement>('[data-assistant-help]'))?.focus({ preventScroll: true })
      }
      restoreFor.current = null; invoker.current = null
      return
    }
    const previous = document.activeElement
    const focusPane = !defaultPaired || invoker.current !== null || root.current!.getBoundingClientRect().width < hostMinimum + railMinimum + 4
    if (!invoker.current && previous instanceof HTMLElement && previous !== document.body && !pane.current?.contains(previous)) invoker.current = previous
    if (focusPane && !pane.current?.contains(previous)) pane.current?.focus({ preventScroll: true })
  }, [active, key, overlay, defaultPaired, general])
  function toggle(next: boolean) {
    if (!next) restoreFor.current = key
    if (key) setChoice({ key, opened: next })
    onOpenChange?.(next)
  }
  return <div ref={root} data-screen-assistant-ready={key && !local && !general ? true : undefined} className={cn('relative min-w-0 w-full', general && !active && 'contents', fill && 'flex flex-1', active && 'flex min-h-0 overflow-hidden', active &&
      (local ? 'h-[min(80dvh,740px)]' : 'h-[calc(100dvh-var(--topbar-height,0px))]'))} data-assistant-layout={active ? layoutMode : undefined}
      style={active ? (local ? { maxHeight: height } : { height }) : undefined}
      onClickCapture={e => {
        const toggler = e.target instanceof Element && e.target.closest<HTMLElement>('[data-screen-assistant-toggle]')
        if (toggler) invoker.current = toggler
      }}>
      {/* The workspace column starts at viewport (0,0), including its usual sidebar and topbar insets.
          Containment gives fixed page toolbars/composers that narrower viewport without changing their offsets. */}
      <div className={cn('min-w-0', general && !active && 'contents', fill && 'flex flex-1 flex-col', active && 'flex-1 overflow-auto',
        general && active && (overlay ? 'hidden' : 'flex [contain:layout_paint]'))} inert={active && overlay ? true : undefined}>
        {key && !active && !hideToggle && <div className="flex justify-end px-3 pt-2"><Button ref={trigger} type="button" size="sm" variant="outline"
          aria-expanded={false} aria-controls={id} data-screen-assistant-toggle onClick={() => toggle(true)}><Bot size={16} />Assistant</Button></div>}
        {children}
      </div>
      {active && !overlay && <div role="separator" aria-label={general ? 'Resize help' : 'Resize assistant'} aria-orientation="vertical" aria-valuenow={railWidth} aria-valuemin={railMinimum}
        aria-valuemax={max} tabIndex={0} className={cn('relative z-10 w-1 shrink-0 cursor-col-resize touch-none bg-border focus:bg-primary', chromeInset)}
        onPointerDown={e => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, x: e.clientX, width: railWidth } }}
        onPointerMove={e => { const d = drag.current; if (d?.id === e.pointerId) setPreferred(Math.min(max, Math.max(railMinimum, d.width + d.x - e.clientX))) }}
        onLostPointerCapture={() => { drag.current = null }} onKeyDown={e => {
          if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return
          e.preventDefault(); setPreferred(e.key === 'Home' ? railMinimum : e.key === 'End' ? max : Math.max(railMinimum, Math.min(max, railWidth + (e.key === 'ArrowLeft' ? 16 : -16))))
        }} />}
      {key && (general ? active : visited === key) && <aside key={key} hidden={!active} id={id} tabIndex={-1} ref={pane} role={overlay && !general ? 'dialog' : 'complementary'}
        aria-label={general ? 'Screen help' : 'Robots assistant'} onKeyDown={e => {
          if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); toggle(false) }
        }}
        className={cn('min-w-0 bg-background outline-none', !active && 'hidden', overlay && !general ? 'absolute inset-0 z-30' : 'relative shrink-0',
          general && overlay && 'flex-1', chromeInset, paneClassName)}
        style={paneSize}>
        <Button size="icon" variant="ghost" type="button" className={cn(paneControlClassName, 'left-1')} aria-label={closeLabel} title={closeLabel} aria-expanded={true} aria-controls={id} onClick={() => toggle(false)}>
          <X size={16} aria-hidden />
        </Button>
        {body}
      </aside>}
    </div>
}
