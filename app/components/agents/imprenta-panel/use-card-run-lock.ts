'use client'

import { useCallback, useSyncExternalStore } from 'react'

const changes = new EventTarget()
const noStoredRun = () => false

/** Same-tab storage must survive a graph remount, but cannot be read during SSR. */
export function useCardRunLock(key: string) {
  const subscribe = useCallback((listener: () => void) => {
    changes.addEventListener(key, listener)
    return () => changes.removeEventListener(key, listener)
  }, [key])
  const snapshot = useCallback(() => {
    try { return sessionStorage.getItem(key) !== null } catch { return false } // The save-before-send still fails closed.
  }, [key])
  const awaitingStatus = useSyncExternalStore(subscribe, snapshot, noStoredRun)
  return { awaitingStatus, notifyLock: () => changes.dispatchEvent(new Event(key)) }
}