"use client"

import { useEffect, useRef, useState } from 'react'
import type { CanvasReceipt } from '@/lib/canvas/contracts'
import { CanvasApiError, CanvasUnknownOutcomeError, newCanvasOperationId } from '@/lib/canvas/transport'
import { useCanvasTransport } from '@/lib/canvas/transport/use-canvas-transport'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'

// Only random operation references, never source, asset metadata, credentials or draft text.
const memory = new Map<string, string>()
function load(scope: string) {
  try { return sessionStorage.getItem(scope) ?? memory.get(scope) ?? null } catch { return memory.get(scope) ?? null }
}
function remember(scope: string, operationId: string | null) {
  if (operationId) memory.set(scope, operationId); else memory.delete(scope)
  try { if (operationId) sessionStorage.setItem(scope, operationId); else sessionStorage.removeItem(scope) } catch { /* Memory remains scoped to this tab. */ }
}

export function useLibraryCommand(onSaved: (receipt: CanvasReceipt) => void, onPrevious: (receipt: CanvasReceipt) => void) {
  const api = useCanvasTransport()
  const workspace = useWorkspaceAccessSnapshot()
  const scope = `canvas:library:operation:${workspace?.actor}:${workspace?.siteId}`
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [unknown, setUnknown] = useState<string | null>(() => load(scope))
  // Keep only this mounted form's exact command in memory. No replay from a
  // new form, and never serialize a title, source, or request body to storage.
  const own = useRef<{key:string; send:()=>Promise<CanvasReceipt>} | null>(null)
  const [canRetry, setCanRetry] = useState(false)
  const active = useRef(false)
  const lock = useRef(false)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])

  async function perform(task: (bound: NonNullable<typeof api>, key: string) => Promise<CanvasReceipt>) {
    if (!workspace?.actor || !workspace.siteId || lock.current || unknown) return
    const previous = load(scope)
    if (previous) { setUnknown(previous); return }
    lock.current = true; setBusy(true); setError('')
    const key = newCanvasOperationId()
    const send = () => task(api,key)
    own.current = {key,send}; remember(scope,key)
    await dispatch(key,send)
  }

  async function dispatch(key: string, send: () => Promise<CanvasReceipt>) {
    let receipt: CanvasReceipt | undefined
    try {
      receipt = await send()
      if (load(scope) === key) remember(scope,null)
      own.current = null
      if (active.current) { setUnknown(null); setCanRetry(false) }
    } catch (cause) {
      const uncertain = cause instanceof CanvasUnknownOutcomeError || !(cause instanceof CanvasApiError)
      // On a replay, a denial or missing target under today's permissions cannot
      // disprove a prior commit. Keep that key for status, not a new operation.
      const retain = uncertain || (!!unknown && ['not_found','forbidden','unauthorized','unavailable'].includes(cause.code))
      if (!retain && load(scope) === key) remember(scope,null)
      if (active.current) {
        setUnknown(retain ? key : null); setCanRetry(false)
        setError(cause instanceof CanvasApiError ? cause.message : 'The change could not be confirmed.')
      }
    } finally { lock.current = false; if (active.current) setBusy(false) }
    if (receipt && active.current) onSaved(receipt)
  }

  async function retrySame() {
    const pending = own.current
    if (lock.current || !canRetry || !unknown || pending?.key !== unknown || load(scope) !== unknown) return
    lock.current = true; setBusy(true); setCanRetry(false); setError('')
    await dispatch(unknown,pending.send)
  }

  async function reconcile() {
    if (!api || !unknown || lock.current) return
    lock.current = true; setBusy(true); setCanRetry(false)
    try {
      const receipt = await api.getCanvasOperation(unknown)
      if (receipt) {
        if (load(scope) === unknown) remember(scope,null)
        if (active.current) { setUnknown(null); setError(''); if (own.current?.key === unknown) onSaved(receipt); else onPrevious(receipt) }
      } else if (active.current) {
        setCanRetry(own.current?.key === unknown)
        setError('No receipt is available yet. Do not start a second change for this operation.')
      }
    } catch (cause) {
      if (cause instanceof CanvasApiError && ['version_conflict','patch_conflict','quota_exceeded','asset_unavailable','invalid_binding','archived'].includes(cause.code)) {
        if (load(scope) === unknown) remember(scope,null)
        if (active.current) { setUnknown(null); setError(cause.message) }
      } else if (active.current) setError('Could not verify this operation. No new command was sent.')
    }
    finally { lock.current = false; if (active.current) setBusy(false) }
  }
  return { perform, reconcile, retrySame, canRetry, busy, error, unknown }
}