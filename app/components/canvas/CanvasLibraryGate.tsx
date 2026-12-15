"use client"

import type { ReactNode } from 'react'
import { useCanvasFeatures } from '@/app/canvas/use-canvas-features'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { useOptionalSite } from '@/app/context/SiteContext'
import { Button } from '@/app/components/ui/button'
import { Skeleton } from '@/app/components/ui/skeleton'
import { CanvasLayers } from '@/app/components/ui/icons'

/** Changing the identity key disposes forms, pending results and list/editor state before the next site paints. */
export function CanvasLibraryGate({ children, loadingFallback }: { children: ReactNode; loadingFallback?: ReactNode }) {
  const flags = useCanvasFeatures()
  const scope = useWorkspaceAccessSnapshot()
  const site = useOptionalSite()
  if (site?.isLoading || flags.loading) return loadingFallback ?? <div aria-busy="true" aria-label="Loading Canvas" className="space-y-3 p-6">
    <Skeleton className="h-8 w-40" /><Skeleton className="h-32 w-full" />
  </div>
  if (!scope?.actor || scope.siteId !== site?.currentSite?.id || !flags.editor) {
    return <section className="flex min-h-48 flex-col items-center justify-center gap-3 p-6 text-center" role="status">
      <CanvasLayers size={32} className="text-muted-foreground" /><h2 className="text-lg font-semibold">Canvas unavailable</h2>
      <p className="text-sm text-muted-foreground">{flags.unavailable ? 'Workspace access could not be checked.' : 'Canvas is not available in this workspace.'}</p>
      {flags.unavailable && <Button variant="outline" onClick={flags.retry}>Retry</Button>}
    </section>
  }
  return <div key={`${scope.actor}:${scope.siteId}`} className="min-h-0 min-w-0 flex-1">{children}</div>
}