import type { InstanceLog } from '../types'

// A poll may win the race with the durable INSERT for the same id. Track just
// its provenance, without putting transport fields or raw rows in history.
const provisional = new WeakSet<InstanceLog>()
export const isLiveSnapshot = (log: InstanceLog) => provisional.has(log)

/** The live_only API sends text snapshots, not authoritative database updates. */
export function mergeLiveSummaries(current: InstanceLog[], snapshots: InstanceLog[]): InstanceLog[] {
  const byId = new Map(current.map(row => [row.id, row]))
  let changed = false
  for (const next of snapshots) {
    const saved = byId.get(next.id)
    if (saved?.details_deferred || next.details_deferred) {
      // Never put streamed prose back onto a redacted header. An authoritative
      // UPDATE invalidates open tool details; an identical poll must not.
      if (saved?.details_deferred && (!next.details_deferred || !provisional.has(saved))) continue
      if (saved?.details_deferred && JSON.stringify(saved) === JSON.stringify(next)) continue
    } else if (saved) {
      if (saved.log_type !== next.log_type || saved.message === next.message
        || (saved.details?.streaming === false && next.details?.streaming === true)) continue
      const merged = { ...saved, message: next.message }
      if (provisional.has(saved)) provisional.add(merged)
      byId.set(next.id, merged)
      changed = true
      continue
    }
    provisional.add(next)
    byId.set(next.id, next)
    changed = true
  }
  return changed ? Array.from(byId.values()).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id)) : current
}