import { workspaceViewportHeight } from '@/app/hooks/workspace-viewport-height'
import { useLayoutEffect, useRef } from 'react'

/** The app header and optional assistant bar live outside the studio. Measure their
 * actual footprint rather than subtracting a fixed toolbar height at each breakpoint. */
export function useStudioHeight(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    if (!enabled || !node) return
    const viewport = window.visualViewport
    let dock: Element | null = null
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    function measure() {
      if (!node) return
      const nextDock = document.querySelector('[data-mobile-workspace-navigation]')
      if (nextDock !== dock) {
        if (dock) observer?.unobserve(dock)
        dock = nextDock
        if (dock) observer?.observe(dock)
      }
      const height = `${workspaceViewportHeight(node.getBoundingClientRect().top, dock?.getBoundingClientRect())}px`
      if (node.style.getPropertyValue('--studio-height') !== height) node.style.setProperty('--studio-height', height)
    }
    measure()
    if (node.parentElement) observer?.observe(node.parentElement)
    window.addEventListener('resize', measure)
    viewport?.addEventListener('resize', measure)
    viewport?.addEventListener('scroll', measure)
    return () => {
      observer?.disconnect(); window.removeEventListener('resize', measure)
      viewport?.removeEventListener('resize', measure)
      viewport?.removeEventListener('scroll', measure)
      node.style.removeProperty('--studio-height')
    }
  }, [enabled])
  return ref
}
