import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { basicEfforts, defaultEffort, effortName, isReasoningEffort, type ReasoningEffort } from '@/lib/robots/ask-effort'
import { fetchRead } from '@/lib/http/fetch-read'

type Scope = { actor: string; site: string; id?: string }
type Preference = { scope: Scope; value: ReasoningEffort; brain?: boolean; supported?: boolean; failed?: boolean }
type PendingWrite = { latest: ReasoningEffort; done: Promise<void> }
export type AskEffort = {
  value: ReasoningEffort
  brain?: boolean
  supported?: boolean
  failed?: boolean
  commit: (value: ReasoningEffort) => void
  reportSupport: (supported: boolean) => void
  savePlaceholder: (id: string, value: ReasoningEffort) => Promise<void>
}

async function preference({ actor, site, id }: Scope, value?: ReasoningEffort) {
  const query = new URLSearchParams({ site_id: site, user_id: actor })
  if (id) query.set('instance_id', id)
  const url = `/api/robots/instance/effort?${query}`
  const response = value ? await fetch(url, {
    cache: 'no-store', signal: AbortSignal.timeout?.(15_000),
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reasoning_effort: value }),
  }) : await fetchRead(url, { cache: 'no-store' })
  if (!response.ok) throw new Error('Reasoning effort unavailable.')
  const data = await response.json()
  if ((value && data.reasoning_effort !== value) ||
      (data.reasoning_effort !== null && !isReasoningEffort(data.reasoning_effort))) throw new Error('Invalid effort response.')
  const saved: ReasoningEffort = data.reasoning_effort ?? defaultEffort
  // Discovery is advisory. Only an explicit fixed-model policy limits Brain.
  const brain = data.brain !== false
  // A fixed BYOK model uses its own effort control, not the platform model names.
  const fixed = basicEfforts.find(level => level === effortName(saved)) ?? 'high'
  return { value: brain ? saved : fixed, brain, supported: typeof data.supported === 'boolean' ? data.supported : undefined }
}

export function useAskEffort(enabled: boolean, actor?: string, site?: string,
  instance?: { id?: string; site_id?: string; user_id?: string; is_archived?: boolean } | null, selected?: string): AskEffort | undefined {
  const id = instance?.id
  const eligible = enabled && actor && site && !site.startsWith('demo-') && !instance?.is_archived &&
    (!selected || selected === 'new' || selected === id) && (!id || (instance?.site_id === site && (!instance.user_id || instance.user_id === actor)))
  const scope = useMemo(() => eligible && actor && site ? { actor, site, id } : null, [eligible, actor, site, id])
  const current = useRef<Scope | null>(null)
  const [state, setState] = useState<Preference>()
  const pending = useRef(new Map<string, PendingWrite>())
  const key = JSON.stringify([actor, site, id])

  useLayoutEffect(() => {
    current.current = scope
    // State is visible only for the exact scope object that loaded it.
    if (!scope) return
    let stale = false
    // Do not race a just-confirmed slider change when revisiting its conversation.
    const load = async () => {
      await pending.current.get(key)?.done
      if (stale) return
      const result = await preference(scope)
      if (!stale) setState({ ...result, scope })
    }
    // An older schema or a denied read must not disable ordinary messaging or write a default.
    void load().catch(() => {})
    return () => { stale = true; current.current = null }
  }, [scope, key])

  if (!scope || state?.scope !== scope) return
  function update(change: Partial<Preference>) {
    setState(previous => previous && previous.scope === scope ? { ...previous, ...change } : previous)
  }
  return {
    ...state,
    reportSupport: supported => update({ supported }),
    async savePlaceholder(instanceId, value) {
      if (scope !== current.current || id) throw new Error('Conversation changed.')
      await preference({ ...scope, id: instanceId }, value)
    },
    commit(value) {
      if (scope !== current.current || state.supported === false || !isReasoningEffort(value)) return
      if (!state.brain && !basicEfforts.some(level => level === value)) return
      const active = pending.current.get(key)
      if (value === (active?.latest ?? state.value)) return
      update({ value, failed: false })
      if (!id) return
      // Write in order per conversation. While a PATCH is in flight, only the
      // latest choice matters. Never replace a newer choice with an older ack.
      if (active) { active.latest = value; return }
      const write: PendingWrite = { latest: value, done: Promise.resolve() }
      pending.current.set(key, write)
      write.done = (async () => {
        let confirmed = state.value
        for (;;) {
          const target = write.latest
          try {
            await preference(scope, target)
            confirmed = target
          } catch {
            if (target === write.latest) update({ value: confirmed, failed: true })
          }
          if (target === write.latest) break
        }
        pending.current.delete(key)
      })()
    },
  }
}