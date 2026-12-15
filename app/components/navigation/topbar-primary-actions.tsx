'use client'

import { useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const SLOT_ID = 'page-primary-actions'
const LIST_STATE_SLOT_ID = 'page-primary-list-state'
function subscribe(listener: () => void) {
  const observer = new MutationObserver(listener)
  observer.observe(document.body, { childList: true, subtree: true })
  return () => observer.disconnect()
}
function serverSnapshot() { return null }

/** Keeps page-owned handlers/state while rendering primary actions in the real shell. */
export function TopBarPrimaryActions({ children }: { children: ReactNode }) {
  return <TopBarActionPortal slotId={SLOT_ID}>{children}</TopBarActionPortal>
}

/** The page owns the data. Unmounting it also removes its presentation hint from the shell. */
export function TopBarListState({ empty }: { empty: boolean | undefined }) {
  if (empty === undefined) return null
  return <TopBarActionPortal slotId={LIST_STATE_SLOT_ID}>
    <span data-topbar-list-state={empty ? 'empty' : 'populated'} />
  </TopBarActionPortal>
}

export function TopBarActionPortal({ slotId, children }: { slotId: string; children: ReactNode }) {
  const slot = useSyncExternalStore(subscribe, () => document.getElementById(slotId), serverSnapshot)
  return slot ? createPortal(children, slot) : null
}

export function TopBarPrimaryActionsSlot() {
  return <>
    <span id={LIST_STATE_SLOT_ID} hidden />
    <div id={SLOT_ID} data-page-primary-actions className="flex empty:hidden shrink-0 items-center gap-2 [&_.btn-primary]:!min-w-0 [&_.btn-primary]:!h-9 [&_.btn-primary]:!px-4" />
  </>
}