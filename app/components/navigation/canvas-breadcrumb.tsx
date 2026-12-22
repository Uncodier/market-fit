'use client'

import { ChevronRight } from '@/app/components/ui/icons'
import { NavigationLink } from './NavigationLink'

// Head and pinned revisions have separate slots, even when the pathname is unchanged.
export function canvasBreadcrumbId(canvasId: string, version?: string | number) {
  return `canvas-breadcrumb-${canvasId}-${version ?? 'head'}`
}

export function CanvasBreadcrumbSlot({ canvasId, version }: { canvasId: string; version?: string }) {
  const slotId = canvasBreadcrumbId(canvasId, version)
  return <nav aria-label="Breadcrumb" className="min-w-0">
    <ol className="flex min-w-0 items-center">
      <li className="shrink-0">
        <NavigationLink href="/canvas" className="font-semibold text-muted-foreground hover:text-foreground md:text-xl">Canvas</NavigationLink>
      </li>
      <li className="flex min-w-0 items-center has-[div:empty]:hidden">
        <ChevronRight aria-hidden className="mx-1 h-4 w-4 shrink-0 text-muted-foreground" />
        <div key={slotId} id={slotId} className="grid min-w-0 gap-y-0.5 md:flex md:items-center md:gap-2" />
      </li>
    </ol>
  </nav>
}