import { z } from 'zod'
import { bindingKey, type ScreenBinding } from './contract'
import { locatorSchema, type TurnLocator } from './turn-reference'

const storageKey = 'robots.screen.pending.v1'
const lifetime = 24 * 60 * 60 * 1000, limit = 32
const entrySchema = z.object({ scope: z.string().max(384), expires: z.number().int().positive(), turn: locatorSchema }).strict()
type Entry = z.infer<typeof entrySchema>
export class RecoveryUnavailable extends Error {
  constructor() { super('Private request references are unavailable in this tab. Review the target before starting another request.') }
}

function read(): Entry[] {
  // Fail closed: corrupt or inaccessible storage is not evidence of no turn.
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (raw === null) return []
    if (raw.length > 64 * 1024) throw new RecoveryUnavailable()
    const now = Date.now(), rows = z.array(entrySchema).max(limit).parse(JSON.parse(raw))
    if (rows.some(row => row.expires > now + lifetime) || new Set(rows.map(row => row.scope)).size !== rows.length) throw new RecoveryUnavailable()
    return rows.filter(row => row.expires > now)
  } catch { throw new RecoveryUnavailable() }
}

function write(rows: Entry[]) {
  try {
    if (rows.length) sessionStorage.setItem(storageKey, JSON.stringify(rows))
    else sessionStorage.removeItem(storageKey)
  } catch { throw new RecoveryUnavailable() }
}

function matches(binding: ScreenBinding, { proof, ref, readOnly }: TurnLocator) {
  return binding.siteId === ref.site_id && binding.nodeId === ref.instance_node_id &&
    (!binding.instanceId || binding.instanceId === ref.instance_id) && binding.screen === proof.screen_key &&
    (binding.resourceId === null ? proof.resource.kind === 'collection' : binding.resourceId === proof.resource.id && proof.resource.kind !== 'collection') &&
    (binding.pinnedVersion === undefined || (proof.resource.kind === 'canvas' && proof.resource.version === binding.pinnedVersion)) &&
    readOnly === !!(binding.readOnly || binding.pinnedVersion !== undefined || binding.screen === 'assets')
}

export function pendingTurn(binding: ScreenBinding) {
  const row = read().find(r => r.scope === bindingKey(binding))
  if (row && !matches(binding, row.turn)) throw new RecoveryUnavailable()
  return row?.turn ?? null
}

export function rememberTurn(binding: ScreenBinding, turn: TurnLocator) {
  const rows = read(), scope = bindingKey(binding)
  if (!matches(binding, turn)) throw new RecoveryUnavailable()
  if (rows.some(row => row.scope === scope)) throw new Error('Another request for this target needs a status check.')
  if (rows.length >= limit) throw new Error('Too many unconfirmed requests in this tab. Check their status first.')
  write([...rows, { scope, expires: Date.now() + lifetime, turn }])
}

export function settleTurn(binding: ScreenBinding, turn: TurnLocator) {
  const key = bindingKey(binding)
  write(read().filter(row => row.scope !== key || row.turn.ref.request_id !== turn.ref.request_id))
}

// Completed conversations have no persisted history. A same-realm remount may
// reuse an opaque instance hint, which the server revalidates on every send.
const resolved = new Map<string, { expires: number; instanceId: string }>()
export function resolvedInstance(binding: ScreenBinding) {
  if (binding.instanceId) return binding.instanceId
  const entry = resolved.get(bindingKey(binding))
  return entry && entry.expires > Date.now() ? entry.instanceId : undefined
}
export function rememberInstance(binding: ScreenBinding, instanceId?: string) {
  const key = bindingKey(binding)
  resolved.delete(key)
  if (!instanceId || binding.instanceId) return
  if (resolved.size >= 64) resolved.delete(resolved.keys().next().value!)
  resolved.set(key, { expires: Date.now() + 30 * 60 * 1000, instanceId })
}