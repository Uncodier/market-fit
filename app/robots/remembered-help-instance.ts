import { validate as isUuid, v4 as uuid } from 'uuid'
import { prepareHelpInstance } from '@/lib/robots/create-pending-instance'

export type HelpConversationFrame = HTMLIFrameElement & { helpConversationKey?: string }

/** Read only after helpFrameSession has verified this same-origin host. The
 * resource never travels in the iframe URL or in the assistant prompt. */
export function helpConversationKey() {
  if (typeof window === 'undefined') return undefined
  return (window.frameElement as HelpConversationFrame | null)?.helpConversationKey
}

type Locator = { id: string; pending?: true }

function parseLocator(raw: string | null): Locator | null {
  if (raw === null) return null
  const saved = JSON.parse(raw) as Locator
  if (!saved || typeof saved.id !== 'string' || !isUuid(saved.id) ||
      (saved.pending !== undefined && saved.pending !== true)) {
    throw Error('Invalid conversation locator')
  }
  return saved
}

/** The locator is not an access grant. Every reopen goes through the normal
 * authenticated owner/site/creator and archive checks, including after a timeout. */
export async function prepareRememberedHelpInstance(site: string, actor: string, screen: string, resource: string,
  live: () => boolean, action: 'open' | 'new' | 'replace-unavailable') {
  if (typeof resource !== 'string' || !/^[a-zA-Z0-9_:-]{1,128}$/.test(resource)) return null
  const key = `robots:help-resource:v1:${JSON.stringify([actor, site, screen, resource])}`
  const prepare = async () => {
    let previous: string | null = null
    const id = await prepareHelpInstance(site, actor, live, () => {
      // An unavailable address is only abandoned by an explicit user choice.
      previous = localStorage.getItem(key)
      const saved = action === 'replace-unavailable' ? null : parseLocator(previous)
      if (saved && (action === 'open' || saved.pending)) return { id: saved.id, insert: false }
      const id = uuid()
      // Reserve before the POST. A lost acknowledgement must cause a read, not another insert.
      localStorage.setItem(key, JSON.stringify({ id, pending: true }))
      return { id, insert: true }
    }, denied => {
      if (parseLocator(localStorage.getItem(key))?.id !== denied) return
      if (previous !== null) localStorage.setItem(key, previous)
      else localStorage.removeItem(key)
    })
    if (!id || !live()) return null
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