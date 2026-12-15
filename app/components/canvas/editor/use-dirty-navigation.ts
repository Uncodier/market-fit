import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CanvasDraftSession } from './draft-session'
import { entryNavigation, guardDirtyTraversal } from './dirty-traversal'

type Intent = { settle: (approved: boolean) => void }

export function useDirtyNavigation(session: CanvasDraftSession, report: (message: string) => void) {
  const router = useRouter()
  const current = useRef<Intent | null>(null)
  const [leave, show] = useState<Intent | null>(null)
  const cancel = useCallback(() => {
    current.current?.settle(false); current.current = null; show(null)
  }, [])
  const request = useCallback((settle: Intent['settle']) => {
    current.current?.settle(false)
    const intent = { settle }
    current.current = intent; show(intent)
    return () => { if (current.current === intent) cancel() }
  }, [cancel])
  function guarded(action: () => void) {
    if (session.isDirty) request(ok => { if (ok) action() })
    else { cancel(); action() }
  }
  function proceed(intent: Intent) {
    // A delayed save must not navigate after Cancel, unmount or a newer request.
    if (current.current !== intent || !session.live || session.isDirty) return
    current.current = null; show(null); intent.settle(true)
  }
  async function save(intent: Intent) {
    try { await session.flush(); proceed(intent) }
    catch (e) { if (current.current === intent) report(e instanceof Error ? e.message : 'Could not save this draft.') }
  }
  function discard(intent: Intent, reset: () => boolean) {
    if (current.current !== intent) return
    if (reset()) proceed(intent)
    else report('Check the pending operation before discarding.')
  }

  useEffect(() => () => { current.current?.settle(false); current.current = null }, [session])
  useEffect(() => {
    function before(e: BeforeUnloadEvent) {
      if (session.isDirty) { e.preventDefault(); e.returnValue = '' }
    }
    function click(e: MouseEvent) {
      if (e.defaultPrevented || !session.isDirty || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button !== 0) return
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!link || link.target === '_blank' || link.hasAttribute('download') || link.origin !== location.origin || link.href === location.href) return
      const path = link.pathname + link.search + link.hash
      e.preventDefault(); e.stopPropagation(); request(ok => { if (ok) router.push(path) })
    }
    window.addEventListener('beforeunload', before); document.addEventListener('click', click, true)
    return () => { window.removeEventListener('beforeunload', before); document.removeEventListener('click', click, true) }
  }, [session, router, request])
  useEffect(() => guardDirtyTraversal(() => session.isDirty, request, report), [session, request, report])
  const warnBeforeTraversal = session.isDirty && typeof window !== 'undefined' && !entryNavigation()
  return { leave, guarded, save, discard, cancel, warnBeforeTraversal }
}
