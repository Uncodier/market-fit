import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { GripHorizontal } from '@/app/components/ui/icons'
import type { CanvasLayer } from '@/lib/canvas/model-types'
import layout from './canvas-timeline.module.css'

export type Position = 'before' | 'after'
export type Reorder = (id: string, targetId: string, position: Position) => void
export type Marker = { index: number; position: Position }

function movable(layer: CanvasLayer) { return layer.editable && !layer.locked }

function destination(layers: CanvasLayer[], from: number, index: number, position: Position): Marker | null {
  if (!layers[index] || !movable(layers[index])) return null
  const slot = index + Number(position === 'after')
  if (slot === from || slot === from + 1) return null
  const crossed = layers.slice(Math.min(slot, from), Math.max(slot, from + 1))
  return crossed.every(movable) ? { index, position } : null
}

type Props = {
  layers: CanvasLayer[]; index: number; editable: boolean; onReorder: Reorder
  mark: (marker: Marker | null) => void
  children: ReactNode
}

function revealRow(row: HTMLElement, list: HTMLElement) {
  const rect = row.getBoundingClientRect(), bounds = list.getBoundingClientRect()
  if (rect.top < bounds.top) list.scrollTop += rect.top - bounds.top
  else if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom - bounds.bottom
}

export function TimelineTrackHeader({ layers, index, editable, onReorder, mark, children }: Props) {
  const drag = useRef<{
    pointer:number; y:number; xNow:number; yNow:number; layers:CanvasLayer[]; owner:HTMLButtonElement;
    list:HTMLElement; frame:number | null
  } | null>(null)
  const grip = useRef<HTMLButtonElement>(null), movedByKey = useRef(false)
  const suppressClick = useRef(false)
  const layer = layers[index], disabled = !editable || !movable(layer) || layers.length < 2

  useLayoutEffect(() => {
    if (!movedByKey.current || !grip.current) return
    movedByKey.current = false
    grip.current.focus({ preventScroll: true })
    const row = grip.current.closest<HTMLElement>('[data-track-index]'), scroll = row?.closest<HTMLElement>('[role="region"]')
    if (row && scroll) revealRow(row, scroll)
  }, [index])
  useLayoutEffect(() => () => {
    if (drag.current?.frame != null) cancelAnimationFrame(drag.current.frame)
    drag.current = null
  }, [layers, disabled])

  function hit() {
    const start = drag.current
    if (!start || start.layers !== layers || disabled || Math.abs(start.y - start.yNow) < 3) return null
    // Pointer capture keeps events on the source handle; hit-test the actual row under it.
    const row = document.elementFromPoint(start.xNow, start.yNow)?.closest<HTMLElement>('[data-track-index]')
    if (!row || row.parentElement !== start.owner.closest('[data-track-index]')?.parentElement) return null
    const rect = row.getBoundingClientRect()
    return destination(layers, index, Number(row.dataset.trackIndex), start.yNow < rect.top + rect.height / 2 ? 'before' : 'after')
  }
  function edgeScroll() {
    const start = drag.current
    if (!start || start.frame !== null || start.list.scrollHeight <= start.list.clientHeight) return
    const bounds = start.list.getBoundingClientRect(), {xNow:x,yNow:y} = start
    if (x < bounds.left || x > bounds.right || y < bounds.top || y >= bounds.bottom) return
    const band = Math.min(28, bounds.height / 4)
    const step = y < bounds.top + band ? -6 : y > bounds.bottom - band ? 6 : 0
    if (!step || (step < 0 ? start.list.scrollTop <= 0 : start.list.scrollTop >= start.list.scrollHeight - start.list.clientHeight - 1)) return
    start.frame = requestAnimationFrame(() => {
      start.frame = null
      start.list.scrollTop += step
      mark(hit()); edgeScroll()
    })
  }
  function cancel() {
    const current = drag.current
    if (!current) return
    drag.current = null; mark(null)
    if (current.frame !== null) cancelAnimationFrame(current.frame)
    if (current.owner.hasPointerCapture?.(current.pointer)) current.owner.releasePointerCapture(current.pointer)
  }
  return <div className={layout.header} data-movable={!disabled || undefined}
    onKeyDownCapture={e => {
      suppressClick.current = false
      if (e.key === 'Escape' && drag.current) { e.stopPropagation(); suppressClick.current = true; cancel() }
    }}
    onClickCapture={e => {
      if (suppressClick.current) { e.stopPropagation(); suppressClick.current = false }
    }}
    onPointerDown={e => {
      if (e.button === 0 && !drag.current) suppressClick.current = false
      if (disabled || e.button !== 0 || e.isPrimary === false || drag.current) return
      const owner = (e.target as Element).closest('button')
      const scroll = owner?.closest<HTMLElement>('[role="region"]')
      if (!owner || !scroll || (e.pointerType === 'touch' && owner !== grip.current)) return
      // WebKit's default mouse focus can blur the handle immediately after we capture it.
      e.preventDefault()
      owner.setPointerCapture(e.pointerId); owner.focus({ preventScroll: true })
      drag.current = { owner, pointer: e.pointerId, y: e.clientY, xNow: e.clientX, yNow: e.clientY, layers, list: scroll, frame: null }
    }}
    onPointerMove={e => {
      if (!drag.current || drag.current.pointer !== e.pointerId) return
      drag.current.xNow = e.clientX; drag.current.yNow = e.clientY
      if (Math.abs(drag.current.y - e.clientY) >= 3) { suppressClick.current = true; edgeScroll() }
      mark(hit())
    }}
    onPointerUp={e => {
      if (!drag.current || drag.current.pointer !== e.pointerId) return
      drag.current.xNow = e.clientX; drag.current.yNow = e.clientY
      if (Math.abs(drag.current.y - e.clientY) >= 3) suppressClick.current = true
      const target = hit(); cancel()
      if (target) onReorder(layer.id, layers[target.index].id, target.position)
    }}
    onPointerCancel={e => { if (drag.current?.pointer === e.pointerId) cancel() }}
    onLostPointerCapture={e => { if (drag.current?.pointer === e.pointerId) cancel() }}
    onBlur={cancel}>
    <button ref={grip} type="button" disabled={disabled} className={layout.reorder}
      aria-label={`Reorder ${layer.name}`} aria-keyshortcuts="ArrowUp ArrowDown"
      title="Drag to reorder, or use the Up and Down arrow keys"
      onKeyDown={e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault(); e.stopPropagation()
        if (disabled || drag.current) return
        const up = e.key === 'ArrowUp', target = destination(layers, index, index + (up ? -1 : 1), up ? 'before' : 'after')
        if (target) { movedByKey.current = true; onReorder(layer.id, layers[target.index].id, target.position) }
      }}>
      <GripHorizontal size={14} />
    </button>{children}
  </div>
}