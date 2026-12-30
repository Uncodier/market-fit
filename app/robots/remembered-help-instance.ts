import { validate as isUuid, v4 as uuid } from 'uuid'
import { prepareHelpInstance } from '@/lib/robots/create-pending-instance'

export type HelpConversationFrame = HTMLIFrameElement & { helpConversationKey?: string }

/** Read only after helpFrameSession has verified this same-origin host. The
 * resource never travels in the iframe URL or in the assistant prompt. */
export function helpConversationKey() {
  if (typeof window === 'undefined') return undefined
  return (window.frameElement as HelpConversationFrame | null)?.helpConversationKey
}

type Locator = { id: string; pending?: true; previousId?: string }
export type HelpInstanceAction = 'open' | 'lookup' | 'new' | 'replace-unavailable' | { reconnect: string } | { createFrom: string | null }

function storageKey(site: string, actor: string, screen: string, resource: string) {
  return `robots:help-resource:v1:${JSON.stringify([actor, site, screen, resource])}`
}

function parseLocator(raw: string | null): Locator | null {
  if (raw === null) return null
  const saved = JSON.parse(raw) as Locator
  if (!saved || typeof saved.id !== 'string' || !isUuid(saved.id) ||
      (saved.pending !== undefined && saved.pending !== true) ||
      (saved.previousId !== undefined && (!saved.pending || typeof saved.previousId !== 'string' || !isUuid(saved.previousId)))) {
    throw Error('Invalid conversation locator')
  }
  return saved
}

function confirmedId(raw: string | null) {
  try {
    const saved = parseLocator(raw)
    return saved?.pending ? saved.previousId : saved?.id
  } catch {
    return undefined
  }
}

export function previousHelpInstance(site: string, actor: string, screen: string, resource: string) {
  try {
    return parseLocator(localStorage.getItem(storageKey(site, actor, screen, resource)))?.previousId
  } catch {
    return undefined
  }
}

/** The locator is not an access grant. Every reopen goes through the normal
 * authenticated owner/site/creator and archive checks, including after a timeout. */
export async function prepareRememberedHelpInstance(site: string, actor: string, screen: string, resource: string,
  live: () => boolean, action: HelpInstanceAction, onMissing?: (raw: string | null) => void) {
  if (typeof resource !== 'string' || !/^[a-zA-Z0-9_:-]{1,128}$/.test(resource)) return null
  const key = storageKey(site, actor, screen, resource)
  const reconnect = typeof action === 'object' && 'reconnect' in action ? action.reconnect : undefined
  if (typeof action === 'object' && 'reconnect' in action && (typeof reconnect !== 'string' || !isUuid(reconnect))) return null
  const prepare = async () => {
    let previous: string | null = null
    const id = await prepareHelpInstance(site, actor, live, () => {
      // An unavailable address is only abandoned by an explicit user choice.
      previous = localStorage.getItem(key)
      if (action === 'lookup' && previous === null) {
        onMissing?.(null)
        return null
      }
      if (reconnect) return { id: reconnect, insert: false }
      const creating = typeof action === 'object' && 'createFrom' in action
      if (creating && previous !== action.createFrom) return null
      const saved = creating || action === 'replace-unavailable' ? null : parseLocator(previous)
      if (saved && (action === 'open' || action === 'lookup' || saved.pending)) return { id: saved.id, insert: false }
      const id = uuid()
      // Reserve before the POST. A lost acknowledgement must cause a read, not another insert.
      const previousId = saved?.id ?? confirmedId(previous)
      localStorage.setItem(key, JSON.stringify({ id, pending: true, previousId }))
      return { id, insert: true }
    }, { screen, resource }, denied => {
      if (parseLocator(localStorage.getItem(key))?.id !== denied) return
      if (previous !== null) localStorage.setItem(key, previous)
      else localStorage.removeItem(key)
    }, () => {
      if (action === 'lookup' && localStorage.getItem(key) === previous) onMissing?.(previous)
    })
    if (!id || !live()) return null
    if (reconnect) {
      // Never publish an unverified address or roll back a concurrent tab's selection.
      if (id !== reconnect || localStorage.getItem(key) !== previous) return null
      localStorage.setItem(key, JSON.stringify({ id }))
      return id
    }
    const saved = parseLocator(localStorage.getItem(key))
    if (saved?.id !== id) return null
    if (saved.pending) localStorage.setItem(key, JSON.stringify({ id }))
    return id
  }
  try {
    // Serialize simultaneous first opens in different tabs when Web Locks are available.
    if (!navigator.locks) return await prepare()
    return await navigator.locks.request(key, { signal: AbortSignal.timeout(16_000) }, prepare)
  } catch {
    // No untracked insert when storage is unavailable or cannot be validated.
    return null
  }
}