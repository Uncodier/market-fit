import { validate as isUuid, v4 as uuid } from 'uuid'
import { isDemoModeActive } from '@/lib/demo-utils'

/** The parent marker and opaque session identify this particular Help surface. They are
 * not grants. The child must independently verify the actor, site, screens and database row. */
export function helpFrameSession(actor: string, site: string, guide: string | null, origin: string | null) {
  if (typeof window === 'undefined' || !isUuid(actor) || !isUuid(site) || isDemoModeActive()) return null
  try {
    // frameElement is null for a top-level document or a cross-origin embedding.
    const frame = window.frameElement
    if (!frame?.isConnected || frame.tagName !== 'IFRAME' || frame.getAttribute('data-robots-help') !== 'true' ||
        frame.getAttribute('data-robots-actor') !== actor || frame.getAttribute('data-robots-site') !== site) return null
    const src = new URL(frame.getAttribute('src') ?? '', window.location.origin)
    if (src.origin !== window.location.origin || src.pathname !== '/robots' ||
        src.searchParams.get('artifact') !== 'true' || src.searchParams.get('help') !== 'true' ||
        src.searchParams.get('helpScreen') !== guide || src.searchParams.get('originScreen') !== origin) return null
    const session = frame.getAttribute('data-robots-session')
    return session && isUuid(session) ? session : null
  } catch {
    return null
  }
}

// A single tab-local locator survives iframe recreation. No row contents or grants are
// persisted. Another host lifetime cannot inherit the conversation, even on the same page.
const storageKey = 'robots-help-instance:v1'

export function releaseDeniedHelpInstance(binding: string, id: string) {
  if (sessionStorage.getItem(storageKey) === JSON.stringify({ binding, id })) sessionStorage.removeItem(storageKey)
}

export function claimHelpInstance(binding: string, replaceId?: string) {
  const raw = sessionStorage.getItem(storageKey)
  if (raw !== null) {
    const saved = JSON.parse(raw) as { binding: unknown; id: unknown }
    if (saved.binding === binding) {
      if (typeof saved.id !== 'string' || !isUuid(saved.id)) throw new Error('Invalid conversation locator')
      if (saved.id !== replaceId) return { id: saved.id, insert: false }
    }
  }
  const id = uuid()
  // Fail closed if the address can't be recorded before dispatch. A later retry must
  // never replay an ambiguous insert with a different UUID.
  sessionStorage.setItem(storageKey, JSON.stringify({ binding, id }))
  return { id, insert: true }
}