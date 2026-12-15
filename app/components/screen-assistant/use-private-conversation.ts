'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { freezeEnvelope, type ScreenAssistantAdapter, type ScreenEnvelope } from './contract'
import { readPrivateTurn, ScreenAccessLost, ScreenNotStarted, ScreenUnconfirmed, type ScreenReply } from './private-turn'
import { pendingTurn, RecoveryUnavailable, rememberInstance, rememberTurn, resolvedInstance, settleTurn } from './pending-turns'
import { turnLocator, type TurnLocator } from './turn-reference'
import { createPendingInstance } from '@/lib/robots/create-pending-instance'

type Turn = { id: string; message?: string; reply?: ScreenReply }
type Phase = 'idle' | 'creating' | 'preparing' | 'running' | 'unknown' | 'checking' | 'unavailable'

/** Owned by one keyed binding in one tab. The ordinary instance log is NOT a
 * private transcript. Never use its poller, subscriptions, retries or uploads. */
export function usePrivateConversation(adapter: ScreenAssistantAdapter) {
  const [draft, setDraft] = useState(''), [dismissed, dismiss] = useState(false)
  const [resume] = useState(() => {
    try { return pendingTurn(adapter.binding) } catch { return new RecoveryUnavailable() }
  })
  const [phase, setPhase] = useState<Phase>(resume instanceof Error ? 'unavailable' : resume ? 'unknown' : 'idle')
  const [notice, setNotice] = useState(resume instanceof Error ? resume.message : resume ? 'A previous request is unconfirmed. Check its status.' : '')
  const [turns, setTurns] = useState<Turn[]>([])
  const instance = useRef(resolvedInstance(adapter.binding)), pending = useRef<TurnLocator | null>(resume instanceof Error ? null : resume)
  const active = useRef<AbortController | null>(null), mounted = useRef(false)
  const creating = useRef(false)
  const host = useRef(adapter)
  useLayoutEffect(() => { host.current = adapter }, [adapter])
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; active.current?.abort(); active.current = null }
  }, [])

  async function startInstance(isCurrent: () => boolean) {
    if (!mounted.current || !isCurrent() || active.current || pending.current || creating.current ||
        phase !== 'idle' || adapter.binding.instanceId || adapter.binding.nodeId) return false
    const { siteId, actorId } = adapter.binding
    creating.current = true
    setPhase('creating')
    const live = () => mounted.current && isCurrent()
    try {
      const created = await createPendingInstance(siteId, live, actorId)
      if (!created || !live()) return false
      instance.current = created.id
      rememberInstance(adapter.binding, created.id)
      setTurns([]); setDraft(''); dismiss(false); setNotice('')
      return true
    } finally {
      creating.current = false
      if (mounted.current) setPhase('idle')
    }
  }

  async function submit(statusOnly = false) {
    if (!mounted.current || active.current || creating.current || phase === 'unavailable' || statusOnly !== !!pending.current || (!statusOnly && !draft.trim())) return
    const controller = new AbortController()
    active.current = controller
    const live = () => mounted.current && active.current === controller
    let input: ScreenEnvelope | TurnLocator | null = pending.current
    setNotice('')
    try {
      if (!statusOnly) {
        setPhase('preparing')
        // The imperative sample is taken before awaiting any save or instance resolution.
        const sample = await adapter.freezeBeforeSend()
        if (!live()) return
        if (controller.signal.aborted) throw new Error('Stopped before sending.')
        input = freezeEnvelope(adapter.binding, sample, draft.trim(), instance.current, dismissed)
        const original = turnLocator(input)
        // Journal the locator before the first byte of the dispatch. If the tab
        // cannot do that, losing the response would allow a duplicate on reload.
        rememberTurn(adapter.binding, original)
        pending.current = original
        const turn = { id: input.request_id, message: input.message }
        setTurns(prev => [...prev.slice(-63), turn])
      }
      const original = pending.current
      if (!input || !original) return
      setPhase(statusOnly ? 'checking' : 'running')
      const reply = await readPrivateTurn(adapter.binding.actorId, input, controller.signal)
      if (!live()) return
      settleTurn(adapter.binding, original)
      instance.current = reply.instanceId
      rememberInstance(adapter.binding, reply.instanceId)
      pending.current = null
      const id = original.ref.request_id
      setTurns(prev => prev.some(turn => turn.id === id) ? prev.map(turn => turn.id === id ? { ...turn, reply } : turn) : [...prev.slice(-63), { id, reply }])
      setDraft(''); dismiss(false); setPhase('idle')
      if (reply.receipt) {
        const { resource } = original.proof, current = host.current.selection?.hint.resource
        // A recovered node request may predate a new node binding or draft. Its
        // receipt is an explicit link, never an instruction to update the card.
        if (!(reply.replayed && adapter.binding.nodeId) && (resource.kind === 'collection' ||
          (resource.kind === 'canvas' && current?.kind === 'canvas' && current.id === resource.id && current.version === resource.version))) {
          try { host.current.onReceipt?.(reply.receipt, resource.kind === 'canvas' ? resource.version : undefined) }
          catch { setNotice('Saved revision confirmed. Open it to review the changes.') }
        }
      }
    } catch (e) {
      if (!live()) return
      const original = pending.current
      const denied = e instanceof ScreenAccessLost || (e instanceof ScreenNotStarted && [401,403,404].includes(e.status))
      if (denied) {
        setDraft(''); setTurns([]); instance.current = adapter.binding.instanceId; rememberInstance(adapter.binding)
      }
      if (original && (statusOnly || !(e instanceof ScreenNotStarted))) {
        setPhase('unknown'); setNotice(e instanceof ScreenAccessLost || e instanceof ScreenUnconfirmed ? e.message : 'Outcome unconfirmed. Check status; this will not resend your message.')
      } else if (e instanceof RecoveryUnavailable) {
        setPhase('unavailable'); setNotice(e.message)
      } else {
        if (original) {
          try { settleTurn(adapter.binding, original) } catch { setPhase('unavailable'); setNotice(new RecoveryUnavailable().message); return }
          setTurns(prev => prev.filter(turn => turn.id !== original.ref.request_id))
        }
        pending.current = null; setPhase('idle'); setNotice(e instanceof Error ? e.message : 'Could not verify the target. No message was sent.')
      }
    } finally { if (live()) active.current = null }
  }
  return { draft, setDraft, dismissed, dismiss, phase, notice, turns, submit, startInstance, stop: () => active.current?.abort() }
}