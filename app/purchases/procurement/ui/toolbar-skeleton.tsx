'use client'

import { StickyHeader } from '@/app/components/ui/sticky-header'
import { ProcurementToolbarShape } from './toolbar-shape'

/** Mirrors ProcurementToolbar's mobile filter button and desktop filter/action groups. */
export function ProcurementToolbarSkeleton() {
  return <StickyHeader>
    <ProcurementToolbarShape />
  </StickyHeader>
}
