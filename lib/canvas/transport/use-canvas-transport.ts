'use client'

import { useMemo } from 'react'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { createCanvasTransport } from './index'

/** Requests from a stale tab must not create a Canvas in a newly selected site/actor. */
export function useCanvasTransport() {
  const context = useWorkspaceAccessSnapshot()
  const actorId = context?.actor
  const siteId = context?.siteId
  return useMemo(() => createCanvasTransport(actorId && siteId ? { actorId, siteId } : null), [actorId, siteId])
}