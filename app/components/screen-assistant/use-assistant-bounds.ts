import { workspaceViewportHeight } from '@/app/hooks/workspace-viewport-height'
import { useLayoutEffect, useState, type RefObject } from 'react'

/** Page panes begin after host chrome. Card panes keep their own height. */
export function useAssistantBounds(root: RefObject<HTMLDivElement | null>, active: boolean, local: boolean) {
  const [bounds, setBounds] = useState<{ width: number; height?: number }>({ width: 0 })
  useLayoutEffect(() => {
    if (!active || !root.current) return
    const el = root.current
    const viewport = window.visualViewport
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    let dock: Element | null = null
    function measure() {
      const { width, top } = el.getBoundingClientRect()
      const visibleDock = local ? null : document.querySelector('[data-mobile-workspace-navigation]')
      if (dock !== visibleDock) {
        if (dock) observer?.unobserve(dock)
        dock = visibleDock
        if (dock) observer?.observe(dock)
      }
      const height = local ? (viewport && viewport.scale !== 1 ? window.innerHeight : viewport?.height)
        : workspaceViewportHeight(top, dock?.getBoundingClientRect())
      setBounds(prev => prev.width === width && prev.height === height ? prev : { width, height })
    }
    // An asset action can open the pane from far down a list. The list will
    // now scroll inside the pane; bring its header back above the split.
    if (!local && window.scrollY > 0) {
      const chromeBottom = Math.max(document.querySelector('[data-topbar]')?.getBoundingClientRect().bottom ?? 0,
        el.previousElementSibling?.getBoundingClientRect().bottom ?? 0)
      if (el.getBoundingClientRect().top < chromeBottom) window.scrollTo({ top: 0, behavior: 'instant' })
    }
    measure()
    observer?.observe(el)
    if (el.previousElementSibling) observer?.observe(el.previousElementSibling)
    window.addEventListener('resize', measure)
    viewport?.addEventListener('resize', measure)
    viewport?.addEventListener('scroll', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      viewport?.removeEventListener('resize', measure)
      viewport?.removeEventListener('scroll', measure)
    }
  }, [root, active, local])
  return bounds
}