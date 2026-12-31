import { useLayoutEffect, useRef, useState } from 'react'

export function useViewerFullscreen(available: boolean) {
  const viewer = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const [active, setActive] = useState(false)

  async function enter() {
    const pane = viewer.current
    if (!available || !pane) return
    if (document.fullscreenEnabled && pane.requestFullscreen) {
      try {
        await pane.requestFullscreen()
        if (document.fullscreenElement === pane) setActive(true)
        return
      } catch { /* Use the viewport when native fullscreen is restricted. */ }
    }
    if (!pane.isConnected) return
    // Lift the existing viewer above clipping ancestors without moving its iframe.
    if (typeof pane.showPopover === 'function') {
      pane.setAttribute('popover', 'manual')
      try { pane.showPopover() } catch { pane.removeAttribute('popover') }
    }
    setActive(true)
  }

  function exit() {
    const pane = viewer.current
    if (pane && document.fullscreenElement === pane) {
      void document.exitFullscreen().catch(() => setActive(document.fullscreenElement === pane))
    } else {
      pane?.removeAttribute('popover')
      setActive(false)
    }
  }

  useLayoutEffect(() => {
    const pane = viewer.current
    if (!active) {
      if (restoreFocus.current) trigger.current?.focus({ preventScroll: true })
      restoreFocus.current = false
      return
    }
    if (!available || !pane) {
      exit()
      return
    }
    restoreFocus.current = true
    pane.focus({ preventScroll: true })
    function sync() {
      if (document.fullscreenElement !== pane) setActive(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        exit()
      }
    }
    function keepFocus(event: FocusEvent) {
      if (event.target instanceof Node && !pane?.contains(event.target)) pane?.focus({ preventScroll: true })
    }
    document.addEventListener('fullscreenchange', sync)
    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('focusin', keepFocus)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('focusin', keepFocus)
    }
  }, [active, available])

  return { viewer, trigger, active, enter, exit }
}