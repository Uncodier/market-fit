// The bundled DOM types include history entries but not the Navigation interface.
interface EntryNavigation extends EventTarget {
  currentEntry: { key: string } | null
  traverseTo(key: string): { finished: Promise<unknown> }
}
interface EntryChange extends Event {
  navigationType: string | null
  from: { key: string; sameDocument: boolean }
}
interface Navigate extends Event {
  navigationType: string
  destination: { sameDocument: boolean }
  signal: AbortSignal
  canIntercept: boolean
  intercept(options: { precommitHandler(): Promise<void> }): void
}
type Request = (settle: (approved: boolean) => void) => () => void

// Some older engines run window's at-target listeners in registration order,
// including capture listeners. A late guard there cannot shield Next's earlier
// popstate listener. Probe a private EventTarget, not live history or a UA name.
let captureFirst: boolean | undefined
function captureBeforeBubble() {
  if (captureFirst !== undefined) return captureFirst
  const target = new EventTarget()
  let bubbleRan = false
  target.addEventListener('probe', () => { bubbleRan = true })
  target.addEventListener('probe', e => e.stopImmediatePropagation(), true)
  target.dispatchEvent(new Event('probe'))
  captureFirst = !bubbleRan
  return captureFirst
}
export function entryNavigation() {
  const nav = (window as Window & { navigation?: EntryNavigation }).navigation
  if (!nav?.currentEntry || typeof nav.traverseTo !== 'function') return null
  return 'NavigationPrecommitController' in window || captureBeforeBubble() ? nav : null
}

/** Hold the original traversal before commit: no popstate, URL change, replay
 * or second router action. Rejecting the precommit promise means Stay. */
export function guardDirtyTraversal(dirty: () => boolean, request: Request, report: (s: string) => void) {
  const nav = entryNavigation()
  // Legacy popstate has neither entry keys nor a direction. Do not guess.
  if (!nav) return
  if (!('NavigationPrecommitController' in window)) return guardByEntry(nav, dirty, request, report)

  let live = true
  function navigate(event: Event) {
    const e = event as Navigate
    if (e.navigationType !== 'traverse' || !e.destination.sameDocument || !e.canIntercept ||
        !e.cancelable || e.defaultPrevented || !dirty()) return
    e.intercept({ precommitHandler: () => new Promise<void>((resolve, reject) => {
      const abort = () => reject(new DOMException('Navigation canceled.', 'AbortError'))
      if (!live || e.signal.aborted) return abort()
      const cancel = request(ok => {
        e.signal.removeEventListener('abort', cancel)
        if (ok) resolve(); else abort()
      })
      e.signal.addEventListener('abort', cancel, { once: true })
    }) })
  }
  nav.addEventListener('navigate', navigate)
  return () => { live = false; nav.removeEventListener('navigate', navigate) }
}

// WebKit without precommit moves its internal history cursor even when a
// traverse event is canceled. Restore by native keys before the router consumes
// popstate, then offer the exact destination. No sentinels or state rewrites.
function guardByEntry(nav: EntryNavigation, dirty: () => boolean, request: Request, report: (s: string) => void) {
  let live = true
  let restore: { from: string; to: string } | undefined
  const unavailable = () => { if (live) report('History changed. Try navigating again.') }

  function change(event: Event) {
    const e = event as EntryChange, to = nav.currentEntry?.key
    if (e.navigationType !== 'traverse') {
      if (to !== restore?.from && to !== restore?.to) restore = undefined
      return
    }
    if (!e.from.sameDocument || !to) { restore = undefined; return }
    if (to === restore?.from || (!restore && !dirty())) return
    // Another traversal can supersede an unfinished return. Keep the original
    // editor entry, but only offer the destination the browser actually reached.
    restore = { from: restore?.from ?? e.from.key, to }
  }
  function pop(event: PopStateEvent) {
    const attempt = restore, key = nav.currentEntry?.key
    if (!attempt) return
    if (key === attempt.from) {
      event.stopImmediatePropagation(); restore = undefined
      request(ok => {
        if (!ok) return
        if (!live || nav.currentEntry?.key !== attempt.from) return unavailable()
        // Save/discard has made this session clean. No unconditional bypass:
        // a new edit before the replay commits must still be protected.
        void nav.traverseTo(attempt.to).finished.catch(unavailable)
      })
    } else if (key === attempt.to) {
      event.stopImmediatePropagation()
      void nav.traverseTo(attempt.from).finished.catch(() => {
        if (restore === attempt) { restore = undefined; unavailable() }
      })
    }
  }
  nav.addEventListener('currententrychange', change)
  window.addEventListener('popstate', pop, true)
  return () => {
    live = false; restore = undefined
    nav.removeEventListener('currententrychange', change)
    window.removeEventListener('popstate', pop, true)
  }
}
