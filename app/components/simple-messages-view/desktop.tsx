'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import type { ApiPostResult, PostWithRetryOptions } from './hooks/send-message-reliability'

type Scope = { userId: string; siteId: string; instanceId: string }
type Native = {
  version: 1
  choose(scope: Scope): Promise<string | null>
  revoke(grant: string): Promise<void>
  onStop(callback: (grant: string) => void): () => void
  ask(input: { grant: string; requestId: string; message: string; effort?: string },
    accepted: (address: { instanceId: string; userLogId: string }) => void): Promise<ApiPostResult>
}
declare global { interface Window { makinariDesktop?: Native } }

// In memory only. Never include a folder, device key or a grant in drafts, localStorage or queue rows.
let selection: (Scope & { grant: string }) | undefined
export function selectedDesktop(userId?: string, siteId?: string, instanceId?: string) {
  return selection && selection.userId === userId && selection.siteId === siteId && selection.instanceId === instanceId
    ? selection.grant : undefined
}

export async function postDesktop(grant: string, actor: string | undefined, payload: {
  site_id: string; instance_id?: string; request_id: string; message: string; reasoning_effort?: string
}, options: PostWithRetryOptions): Promise<ApiPostResult> {
  const native = window.makinariDesktop
  if (!native || grant !== selectedDesktop(actor, payload.site_id, payload.instance_id) || !actor ||
      (options.canSend && !options.canSend(actor))) {
    return { success: false, retryable: false, execution_started: false, error: { message: 'Choose a folder again.' } }
  }
  try {
    return await native.ask({ grant, requestId: payload.request_id, message: payload.message, effort: payload.reasoning_effort },
      address => options.onAccepted?.(address))
  } catch {
    return { success: false, retryable: false, execution_status: 'unconfirmed', error: {
      code: 'ASSISTANT_STATUS_UNAVAILABLE', message: 'Check this Desktop turn before sending again.' } }
  }
}

export function DesktopPicker({ userId, siteId, instanceId }: Scope) {
  const [native, setNative] = useState<Native>()
  const [grant, setGrant] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const mounted = useRef(false)
  useEffect(() => {
    const sdk = window.makinariDesktop
    if (sdk?.version !== 1) return
    mounted.current = true
    setNative(sdk)
    const unsubscribe = sdk.onStop(id => {
      // Stay pinned to the disconnected mode until the user explicitly switches.
      if (selectedDesktop(userId, siteId, instanceId) === id) setNotice('Disconnected · Select This device again to reconnect')
    })
    return () => {
      mounted.current = false
      unsubscribe()
      const current = selectedDesktop(userId, siteId, instanceId)
      if (current) { selection = undefined; void sdk.revoke(current) }
    }
  }, [userId, siteId, instanceId])
  if (!native) return null
  const choose = async () => {
    setBusy(true); setNotice('')
    try {
      const id = await native.choose({ userId, siteId, instanceId })
      if (id && !mounted.current) { await native.revoke(id); return }
      if (id) { selection = { userId, siteId, instanceId, grant: id }; setGrant(id); setNotice('') }
    } catch { setNotice('Folder unavailable. Check Desktop and try again.') }
    finally { setBusy(false) }
  }
  const cloud = async () => {
    if (!grant) return
    await native.revoke(grant)
    selection = undefined; setGrant(undefined); setNotice('')
  }
  return <div className="pointer-events-auto mx-auto flex max-w-[800px] flex-wrap items-center gap-1 text-xs">
    <Button type="button" size="sm" disabled={busy} variant={grant ? 'ghost' : 'secondary'} aria-pressed={!grant} onClick={cloud}>Cloud</Button>
    <Button type="button" size="sm" disabled={busy} variant={grant ? 'secondary' : 'ghost'} aria-pressed={!!grant} onClick={choose}>This device</Button>
    <span role="status" className="text-muted-foreground">{notice || (grant ? 'Local files · Online model · Approve each request' : '')}</span>
  </div>
}