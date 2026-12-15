'use client'

import { useState, type ReactNode } from 'react'
import type { ProjectAction } from './CanvasProjectForm'
import { CanvasLibraryView } from './CanvasLibraryView'
import { useCanvasList } from './use-canvas-list'

export interface CanvasChoice { canvasId: string; version: number; title: string }

export function CanvasBrowser({ pick = false, revision, wrapResults, onChoose, onAction }: {
  pick?: boolean
  revision?: string
  wrapResults?: (results: ReactNode) => ReactNode
  onChoose: (value: CanvasChoice) => void
  onAction: (action: ProjectAction) => void
}) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'active' | 'archived'>('active')
  const list = useCanvasList(query, status, revision)
  return <CanvasLibraryView wrapResults={wrapResults} pick={pick} items={list.items} loading={list.loading} error={list.error} onRetry={list.refresh}
    query={query} onQueryChange={setQuery} status={status} onStatusChange={setStatus}
    canCreate={list.canCreate} canEdit={list.canEdit} canArchive={list.canArchive} onAction={onAction}
    onChoose={item => onChoose({ canvasId: item.id, version: item.head_version, title: item.title })}
    onFirstPage={list.cursor ? () => list.goTo(null) : undefined} onNextPage={list.next ? () => list.goTo(list.next) : undefined} />
}