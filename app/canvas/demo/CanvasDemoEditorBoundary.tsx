'use client'

import { useMemo, type ReactNode } from 'react'
import { useOptionalSite } from '@/app/context/SiteContext'
import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { IsolatedCanvasAdapter } from '@/app/components/canvas/editor/isolated-adapter'
import { CanvasEditorScreen } from '../CanvasEditorScreen'
import { getDemoCanvasTransport } from './store'

type Target = { canvasId: string; version?: number }

function LocalEditor({ siteId, ...target }: Target & { siteId: string }) {
  const adapter = useMemo(() => ({ siteId, api: getDemoCanvasTransport(siteId) }), [siteId])
  return <IsolatedCanvasAdapter.Provider value={adapter}><CanvasEditorScreen {...target} /></IsolatedCanvasAdapter.Provider>
}

/** Route IDs never select a fixture. Once a known demo is selected, even misses stay local. */
export function CanvasDemoEditorBoundary({ children, ...target }: Target & { children: ReactNode }) {
  const site = useOptionalSite()
  const siteId = site?.currentSite?.id
  if (!site?.isLoading && isKnownDemoSite(siteId)) return <LocalEditor key={siteId} siteId={siteId} {...target} />
  return children
}