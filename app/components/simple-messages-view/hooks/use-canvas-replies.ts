import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CanvasReply } from '@/app/robots/canvas-chat-context'
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'

/** Only the server writes history. Keep live receipt links and legacy replies
 * scoped to this mounted actor/site/instance. */
export function useCanvasReplies(actor?: string, site?: string, instance?: string, selected = instance) {
  const access = useOptionalScreenAccess(), flags = access?.canvasFeatures, owner = access?.verifiedWorkspaceLists
  const allowed = !!actor && !!site && owner?.actorId === actor && owner.siteId === site && access?.isReady &&
    flags?.assistant === true && flags.editor === true && ['canvases', 'aiWorkspace', 'robots'].every(key => access.canAccessNavKey(key))
  const ownerKey = allowed ? JSON.stringify([actor, site]) : null
  // A route can select an instance before its authorized row loads. Do not
  // confuse that with a new composer or expose an answer before the row exists.
  const address = selected === 'new' ? undefined : selected
  const lifetime = useMemo(() => ({ ownerKey, address }), [ownerKey, address])
  const current = useRef<typeof lifetime | null>(null), fromNew = useRef<typeof lifetime | null>(null)
  useLayoutEffect(() => {
    const previous = current.current
    fromNew.current = previous?.ownerKey === ownerKey && !previous.address && address ? previous : null
    current.current = lifetime
  }, [lifetime, ownerKey, address])
  useLayoutEffect(() => () => { current.current = fromNew.current = null }, [])
  const [saved, setSaved] = useState<{ owner: string; address: string; origin: typeof lifetime; items: CanvasReply[] } | null>(null)
  const same = saved && saved.owner === ownerKey && (saved.address === address || saved.origin === lifetime)
  if (saved && !same) setSaved(null)
  const add = useCallback((reply: CanvasReply) => {
    const live = current.current
    if (!ownerKey || !live || live.ownerKey !== ownerKey || (live.address && live.address !== reply.instanceId) ||
        (live !== lifetime && fromNew.current !== lifetime)) return
    if (reply.persisted && !reply.receipt) return
    setSaved(old => ({ owner: ownerKey, address: reply.instanceId, origin: lifetime,
      items: [...(old?.owner === ownerKey && old.address === reply.instanceId ? old.items.filter(x => x.requestId !== reply.requestId) : []).slice(-19), reply] }))
  }, [ownerKey, lifetime])
  return { replies: same && (!address || instance === address) ? saved.items : undefined, add }
}