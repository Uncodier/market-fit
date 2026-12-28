import sha256 from 'crypto-js/sha256'
import { v4 as uuid, validate } from 'uuid'

// A tab-local delivery reference, never a prompt, credential or grant. An
// unresolved queue write must not become a fresh direct Ask after a reload.
const key = 'robots.queue-receipts.v1'
type Entry = { id: string; draft: string; intent: string }
const active = new Set<string>()

export function queueDraftKey(actor: string | undefined, site: string, instance: string | undefined, activity: string, text: string) {
  return sha256(JSON.stringify([actor, site, instance, activity, text])).toString()
}

function entries(): Entry[] {
  const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]')
  if (!Array.isArray(saved) || !saved.every(row => row && validate(row.id) &&
    typeof row.draft === 'string' && typeof row.intent === 'string')) throw Error('Invalid queue references')
  return saved
}

export function hasQueueReceipt(draft: string) {
  try { return entries().some(row => row.draft === draft) } catch { return false }
}

export function reserveQueueWrite(draft: string, options: unknown) {
  const rows = entries()
  const previous = rows.find(row => row.draft === draft)
  const intent = sha256(JSON.stringify(options)).toString()
  if (active.has(draft) || (previous && previous.intent !== intent) || (!previous && rows.length >= 32)) return
  const id = previous?.id ?? uuid()
  if (!previous) sessionStorage.setItem(key, JSON.stringify([...rows, { id, draft, intent }]))
  active.add(draft)
  return { id, retry: !!previous, release(confirmed: boolean) {
    active.delete(draft)
    if (!confirmed) return
    const remaining = entries().filter(row => row.id !== id)
    if (remaining.length) sessionStorage.setItem(key, JSON.stringify(remaining))
    else sessionStorage.removeItem(key)
  } }
}