import { useEffect, type RefObject } from 'react'
import type { CanvasClock } from './clock'

const interactive = 'input, textarea, select, button, a[href], summary, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="button"], [role="tab"], [role="slider"], [role="dialog"], [role="alertdialog"]'

export function usePlaybackShortcut(studio: RefObject<HTMLDivElement | null>, clock: CanvasClock, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== ' ' || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const target = event.target, editor = studio.current
      if (!(target instanceof Element) || !editor || editor.closest('[inert]')) return
      // Body owns focus on entry; don't claim events from the assistant or other workspace chrome.
      if (target !== document.body && !editor.contains(target)) return
      if (target.closest(interactive) && !target.closest('[data-timeline-playback-target]')) return
      event.preventDefault()
      if (!event.repeat) clock.togglePlayback()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [studio, clock, enabled])
}