/** A page pane starts at a document offset, not at its moving position on screen.
 * Otherwise every wheel tick can make the pane taller and create more page to scroll. */
export function workspaceViewportHeight(top: number, dock?: DOMRect) {
  const viewport = window.visualViewport
  // Let the browser magnify the existing layout. Do not refit the studio to a pinched viewport.
  const bottom = viewport && (viewport.scale ?? 1) === 1 ? viewport.offsetTop + viewport.height : window.innerHeight
  const limit = dock?.height ? Math.min(dock.top, bottom) : bottom
  return Math.max(1, Math.floor(limit - Math.max(0, top + window.scrollY)))
}
