import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import type { RecordCategory } from "../actions"
import { isValidSidebarParent } from "../lib/sidebar-category-order"

const dwellMs = 1200
const handleSelector = "[data-rfd-drag-handle-draggable-id]"

interface Options {
  enabled: boolean
  busy: () => boolean
  byId: ReadonlyMap<string, RecordCategory>
  open: (id: string) => void
  reorder: (source: RecordCategory, target: RecordCategory) => void
  nest: (source: RecordCategory, target: RecordCategory) => void
}

interface Feedback {
  source: string
  over?: string
  before?: boolean
  waiting: boolean
  armed: boolean
  outlet: Element | null
}

// Pangea displaces siblings under a stationary mouse. For dwell, keep their actual rows
// in place and translate only the source subtree (which remains in the layout).
export function useSidebarCategoryMouse(options: Options) {
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const updatePreview = useRef<(() => void) | null>(null)
  const suppressClick = useRef(false)
  const { enabled, byId } = options
  // An incoming tree, permission change or unmount invalidates the lift snapshot.
  useLayoutEffect(() => () => stop.current?.(), [enabled, byId])
  useLayoutEffect(() => { updatePreview.current?.() }, [feedback])

  function pointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    // Touch keeps Pangea's long-press/scroll distinction and keyboard keeps its snap sensor.
    if (event.pointerType === "touch" || !event.isPrimary || event.button !== 0 ||
      event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    stop.current?.()
    suppressClick.current = false
    if (!enabled || options.busy() || !(event.target instanceof Element)) return
    const root = event.currentTarget
    const handle = event.target.closest<HTMLElement>(handleSelector)
    const category = byId.get(handle?.dataset.rfdDragHandleDraggableId ?? "")
    const dragged = handle?.closest<HTMLElement>("[data-rfd-draggable-id]")
    if (!category || !dragged || !root.contains(dragged)) return

    const pointerId = event.pointerId, startX = event.clientX, startY = event.clientY
    let x = startX, y = startY, active = false, armed = false
    let over: HTMLElement | null = null, timer: number | undefined
    const original = dragged.getBoundingClientRect()
    let dx = 0, dy = 0
    // Opening a branch above the source shifts its layout position. Compensate so
    // the preview stays at the pointer, without moving or remeasuring every row.
    const positionPreview = () => {
      const rect = dragged.getBoundingClientRect()
      dx += original.left + x - startX - rect.left
      dy += original.top + y - startY - rect.top
      dragged.style.transform = `translate(${dx}px, ${dy}px)`
    }
    const controller = new AbortController()
    const listener = { capture: true, signal: controller.signal }

    const hit = () => {
      const element = document.elementFromPoint(x, y)
      if (!element || !root.contains(element) || dragged.contains(element)) return null
      if (armed && over && element.closest<HTMLElement>("[data-category-child-drop]")?.dataset.categoryChildDrop === over.dataset.categoryRow) return over
      return element.closest<HTMLElement>("[data-category-row]")
    }

    const trackTarget = () => {
      const next = hit()
      if (over === next) return
      over = next
      armed = false
      window.clearTimeout(timer)
      const target = byId.get(next?.dataset.categoryRow ?? "")
      const waiting = !!target && category.parent_category_id !== target.id && isValidSidebarParent(byId, category, target)
      let before: boolean | undefined
      if (next && target && target.id !== category.id && target.site_id === category.site_id && (target.parent_category_id ?? null) === (category.parent_category_id ?? null)) {
        before = next.getBoundingClientRect().top < original.top
      }
      const base = { source: category.id, over: target?.id, waiting, armed: false, outlet: null, before }
      setFeedback(base)
      if (waiting) timer = window.setTimeout(() => {
        if (!next?.isConnected || hit() !== next || options.busy()) return
        armed = true
        options.open(target.id)
        const outlet = next.parentElement?.querySelector(`[data-category-drop-outlet="${CSS.escape(target.id)}"]`) ?? null
        setFeedback({ ...base, armed, outlet })
      }, dwellMs)
    }

    const finish = () => {
      controller.abort()
      window.clearTimeout(timer)
      stop.current = null
      updatePreview.current = null
      if (active) {
        dragged.style.removeProperty("transform")
        dragged.style.removeProperty("pointer-events")
        dragged.style.removeProperty("position")
        dragged.style.removeProperty("z-index")
        delete dragged.dataset.categoryMouseDragging
        setFeedback(null)
      }
    }
    stop.current = finish

    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return
      if (!(e.buttons & 1)) return finish()
      x = e.clientX; y = e.clientY
      if (!active) {
        if (Math.max(Math.abs(x - startX), Math.abs(y - startY)) < 5) return
        active = true
        suppressClick.current = true
        dragged.dataset.categoryMouseDragging = category.id
        Object.assign(dragged.style, { position: "relative", pointerEvents: "none", zIndex: "1" })
        updatePreview.current = positionPreview
        setFeedback({ source: category.id, waiting: false, armed: false, outlet: null })
      }
      e.preventDefault()
      positionPreview()
      trackTarget()
    }, listener)
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return
      x = e.clientX; y = e.clientY
      const row = active ? hit() : null
      const target = byId.get(row?.dataset.categoryRow ?? "")
      const nest = armed && row === over
      finish()
      if (!target || options.busy() || target.id === category.id || target.site_id !== category.site_id) return
      if (nest) options.nest(category, target)
      else if ((category.parent_category_id ?? null) === (target.parent_category_id ?? null)) options.reorder(category, target)
    }, listener)
    window.addEventListener("keydown", e => {
      if (active) { e.preventDefault(); e.stopPropagation() }
      finish()
    }, listener)
    window.addEventListener("pointerout", e => {
      if (e.pointerId === pointerId && !e.relatedTarget) finish()
    }, listener)
    // Capture nested scroll, but not nested blur: normal pointer focus blurs the
    // previously focused button immediately after this pointerdown.
    window.addEventListener("blur", finish, { signal: controller.signal })
    for (const name of ["pointercancel", "pointerdown", "resize", "scroll", "pagehide"]) {
      window.addEventListener(name, finish, listener)
    }
    document.addEventListener("visibilitychange", finish, listener)
  }

  return {
    feedback,
    onPointerDownCapture: pointerDown,
    onClickCapture(event: React.MouseEvent) {
      // Escape/blur can cancel long before mouseup. Block the click from that press,
      // not a later fresh press or a keyboard-generated click.
      if (suppressClick.current && event.detail) {
        event.preventDefault(); event.stopPropagation()
        suppressClick.current = false
      }
    },
  }
}