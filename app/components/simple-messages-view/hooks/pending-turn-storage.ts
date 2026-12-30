import sha256 from 'crypto-js/sha256'
import { isReasoningEffort, type ReasoningEffort } from '@/lib/robots/ask-effort'
import type { HostScreenContext } from '@/app/components/screen-assistant/host-screen'

// Browser-only breadcrumbs, never authority to start, cancel or mark a turn complete.
// A tab survives reload/navigation, but is not shared with another signed-in tab.
const KEY = 'assistant.pending-turns.v1'
export const TURN_TTL_MS = 24 * 60 * 60 * 1000
const MAX_RECORDS = 32
type Receipt = { scope: string; requestId: string; fingerprint: string; expires: number; instanceId?: string; quietSince?: number; hostFingerprint?: string; reasoningEffort?: ReasoningEffort }
export type PendingTurn = {
  reasoningEffort?: ReasoningEffort
  scope: string; actor?: string; siteId: string; instanceId?: string; requestId: string
  message?: string; activity?: string; fingerprint?: string; quietSince?: number; hostFingerprint?: string
}
export const turnScope = (actor?: string, site?: string, instance?: string) => JSON.stringify([actor ?? '', site ?? '', instance ?? ''])
const fingerprint = (id: string, message: string, activity: string) => sha256(JSON.stringify([id, activity, message])).toString()
// Never rebuild request metadata from tab storage. Retry only with the same validated host prop.
export const hostFingerprint = (id: string, host?: HostScreenContext) => host && sha256(JSON.stringify([id, host.key, host.title])).toString()
export function matchesDraft(turn: PendingTurn, message: string, activity: string) {
  return turn.message !== undefined ? turn.message === message && turn.activity === activity
    : turn.fingerprint === fingerprint(turn.requestId, message, activity)
}

function read(): Receipt[] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.slice(-MAX_RECORDS).filter(r => r && typeof r.scope === 'string' &&
      typeof r.requestId === 'string' && /^[\w-]{1,128}$/.test(r.requestId) && /^[0-9a-f]{64}$/.test(r.fingerprint) &&
      Number.isFinite(r.expires) && r.expires > Date.now() && r.expires <= Date.now() + TURN_TTL_MS &&
      (r.instanceId === undefined || typeof r.instanceId === 'string'))
  } catch { return [] }
}
function write(rows: Receipt[]) {
  try {
    if (rows.length) sessionStorage.setItem(KEY, JSON.stringify(rows.slice(-MAX_RECORDS)))
    else sessionStorage.removeItem(KEY)
  } catch { /* Storage may be disabled. In-memory checks still work. */ }
}
export function rememberTurn(turn: PendingTurn) {
  if (!turn.actor || !turn.siteId || turn.message === undefined || !turn.activity) return
  const rows = read().filter(r => !(r.scope === turn.scope && r.requestId === turn.requestId))
  write([...rows, { scope: turn.scope, requestId: turn.requestId, instanceId: turn.instanceId,
    reasoningEffort: turn.reasoningEffort,
    fingerprint: fingerprint(turn.requestId, turn.message, turn.activity), hostFingerprint: turn.hostFingerprint, expires: Date.now() + TURN_TTL_MS }])
}
function relevant(r: Receipt, actor: string, site: string, instance?: string) {
  if (r.scope === turnScope(actor, site, instance)) return true
  return !!instance && r.instanceId === instance && r.scope === turnScope(actor, site)
}
export function restoreTurn(actor?: string, siteId?: string, instanceId?: string, draft?: { message: string; activity: string }): PendingTurn | undefined {
  if (!actor || !siteId) return
  const rows = read()
  const receipt = rows.reverse().find(r => relevant(r, actor, siteId, instanceId) &&
    (!draft || r.fingerprint === fingerprint(r.requestId, draft.message, draft.activity)))
  if (receipt) return { scope: turnScope(actor, siteId, instanceId), siteId, actor,
    reasoningEffort: isReasoningEffort(receipt.reasoningEffort) ? receipt.reasoningEffort : undefined,
    instanceId: receipt.instanceId ?? instanceId, requestId: receipt.requestId, fingerprint: receipt.fingerprint, hostFingerprint: receipt.hostFingerprint,
    quietSince: typeof receipt.quietSince === 'number' && Number.isFinite(receipt.quietSince)
      ? Math.min(Date.now(), receipt.quietSince) : receipt.expires - TURN_TTL_MS }
}
/** Preserve the idle deadline across navigation without extending the receipt's lifetime. */
export function saveTurnClock(turn: PendingTurn, quietSince: number) {
  if (!turn.actor) return
  const rows = read()
  const row = rows.find(r => r.requestId === turn.requestId && relevant(r, turn.actor!, turn.siteId, turn.instanceId))
  if (row && quietSince > (row.quietSince ?? row.expires - TURN_TTL_MS)) { row.quietSince = quietSince; write(rows) }
}
export function forgetTurn(turn: PendingTurn) {
  if (!turn.actor) return
  write(read().filter(r => r.requestId !== turn.requestId || !relevant(r, turn.actor!, turn.siteId, turn.instanceId)))
}

export function bindTurnInstance(turn: PendingTurn, instance: string) {
  if (turn.instanceId || !turn.actor) return
  const rows = read()
  const row = rows.find(r => r.scope === turn.scope && r.requestId === turn.requestId)
  if (row && !row.instanceId) { row.instanceId = instance; write(rows) }
}