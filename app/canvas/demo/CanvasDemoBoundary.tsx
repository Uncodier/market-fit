"use client"

import type { ReactNode } from 'react'
import { useOptionalSite } from '@/app/context/SiteContext'
import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { DemoCanvasCollection } from './DemoCanvasCollection'

/** The demo selector resolves its cookie into SiteContext. URL params alone are not a selection. */
export function CanvasDemoBoundary({ children }: { children: ReactNode }) {
  const siteId = useOptionalSite()?.currentSite?.id
  return isKnownDemoSite(siteId) ? <DemoCanvasCollection key={siteId} siteId={siteId} /> : children
}