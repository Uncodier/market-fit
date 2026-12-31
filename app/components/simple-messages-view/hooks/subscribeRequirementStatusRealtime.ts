import { createClient } from "@/lib/supabase/client"

type Unsubscribe = () => void

type Entry = {
  listeners: Set<() => void>
  channel: { unsubscribe?: () => void } | null
  debounce: ReturnType<typeof setTimeout> | null
}

const subscriptions = new Map<string, Entry>()
const DEBOUNCE_MS = 200

/**
 * One filtered Supabase Realtime channel per instance_id (ref-counted).
 * Avoids the global unfiltered table subscription + guards that dropped events, and
 * avoids multiple hook instances tearing down a shared channel name.
 */
export function subscribeRequirementStatusRealtime(
  instanceId: string, refresh: () => void
): Unsubscribe {
  return subscribeStatusInvalidation(refresh, `requirement_status_inst_${instanceId}`, "requirement_status", `instance_id=eq.${instanceId}`)
}

/** The workspace, composer and preview share this subscription, not competing channels. */
export function subscribeRequirementExecutionRealtime(instanceId: string, requirementId: string, refresh: () => void): Unsubscribe {
  return subscribeStatusInvalidation(refresh, `requirement_execution_${instanceId}_${requirementId}`, "requirements", `id=eq.${requirementId}`)
}

function subscribeStatusInvalidation(refresh: () => void, key: string, table: string, filter: string): Unsubscribe {
  let entry = subscriptions.get(key)
  if (!entry) {
    entry = { listeners: new Set(), channel: null, debounce: null }
    subscriptions.set(key, entry)
  }

  const listener = () => refresh()
  entry.listeners.add(listener)

  if (!entry.channel) {
    const supabase = createClient()
    const ch = supabase
      .channel(key)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter
        },
        () => {
          const current = subscriptions.get(key)
          if (!current || current !== entry) return
          if (current.debounce) {
            clearTimeout(current.debounce)
          }
          current.debounce = setTimeout(() => {
            const latest = subscriptions.get(key)
            if (!latest || latest !== entry) return
            latest.debounce = null
            // Consumers share a scoped SWR key. Refresh once through a mounted
            // consumer's provider, not the unrelated global cache.
            latest.listeners.values().next().value?.()
          }, DEBOUNCE_MS)
        }
      )
      .subscribe()
    entry.channel = ch
  }

  return () => {
    const e = subscriptions.get(key)
    if (!e || e !== entry) return
    e.listeners.delete(listener)
    if (e.listeners.size === 0 && e.channel) {
      if (e.debounce) {
        clearTimeout(e.debounce)
        e.debounce = null
      }
      const supabase = createClient()
      supabase.removeChannel(e.channel as Parameters<typeof supabase.removeChannel>[0])
      e.channel = null
      subscriptions.delete(key)
    }
  }
}
