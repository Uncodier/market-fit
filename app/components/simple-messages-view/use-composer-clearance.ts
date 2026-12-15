import { useLayoutEffect, type RefObject } from 'react'

function clearance(el: HTMLElement) {
  const inset = parseFloat(el.parentElement ? getComputedStyle(el.parentElement).paddingBottom : '') || 0
  const { height } = el.getBoundingClientRect()
  return Math.max(60, Math.ceil((Number.isFinite(height) ? height : el.offsetHeight) + Math.max(24, inset + 8)))
}

/** Reserve the floating controls before paint and after a textarea, notice or selection changes size. */
export function useComposerClearance(ref: RefObject<HTMLDivElement | null>, padding: number, setPadding: (value: number) => void, loading = false, threadId?: string) {
  useLayoutEffect(() => {
    if (!ref.current || loading) return
    const next = clearance(ref.current)
    if (padding !== next) setPadding(next)
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || loading || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setPadding(clearance(el)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, setPadding, loading, threadId])
}