'use client'

import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react'
import type { StartupScreen } from './startup-screens'

type Handoff = { screen: StartupScreen; content: ReactNode; body: ReactNode; release: () => void; windowKey?: string }
export const PreviewHandoff = createContext<Handoff | null>(null)

/** Only the first compatible read may use the prior, explicitly labelled projection.
 * Call after the page's data hooks and never pass its rows to an interactive component. */
export function usePreviewHandoff(screen: StartupScreen, pending: boolean, options?: { bodyOnly?: boolean; windowKey?: string }) {
  const handoff = useContext(PreviewHandoff)
  const current = handoff?.screen === screen ? handoff : null
  const compatible = pending && (!options?.windowKey || options.windowKey === current?.windowKey)
  useLayoutEffect(() => {
    if (current && !compatible) current.release()
  }, [current, compatible])
  return current && compatible ? (options?.bodyOnly ? current.body : current.content) : null
}

/** A route chunk can still be pending after the access gate has opened. */
export function RoutePending({ screen, children }: { screen: StartupScreen; children: ReactNode }) {
  return usePreviewHandoff(screen, true) ?? children
}