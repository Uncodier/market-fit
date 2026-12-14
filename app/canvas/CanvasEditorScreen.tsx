"use client"

import dynamic from 'next/dynamic'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Skeleton } from '@/app/components/ui/skeleton'
import type { CanvasEditorHandle, CanvasEditorSelection, CanvasEditorProps } from '@/app/components/canvas/CanvasEditor'
import { CanvasScreenWithAssistant } from '@/app/components/screen-assistant/CanvasScreenWithAssistant'
import { useIsolatedCanvasAdapter } from '@/app/components/canvas/editor/isolated-adapter'
import { DemoCanvasAssistant } from './demo/DemoCanvasAssistant'

// Pass the handle as a normal prop through the lazy boundary; Next's loadable ref belongs to its loader.
const PageEditor = dynamic(async () => {
  const { CanvasEditor } = await import('@/app/components/canvas/CanvasEditor')
  return function Loaded({ editorRef, ...props }: CanvasEditorProps & { editorRef: React.RefObject<CanvasEditorHandle | null> }) {
    return <CanvasEditor ref={editorRef} {...props} />
  }
}, {
  ssr: false, loading: () => <Skeleton className="min-h-[60dvh] w-full rounded-2xl" aria-label="Loading Canvas editor" />,
})

export function CanvasEditorScreen({ canvasId, version }: { canvasId: string; version?: number }) {
  const router = useRouter()
  const editorRef = useRef<CanvasEditorHandle>(null)
  const [selection, setSelection] = useState<CanvasEditorSelection | null>(null)
  const isolated = useIsolatedCanvasAdapter()
  const editor = <PageEditor editorRef={editorRef} onSelectionChange={setSelection} canvasId={canvasId} version={version} surface="page" detail="full" onClose={() => router.push('/canvas')}
    onOpenCopy={receipt => router.push(`/canvas/${receipt.canvas_id}`)} onEditLatest={() => router.push(`/canvas/${canvasId}`)}
    onViewVersion={v => router.push(`/canvas/${canvasId}?version=${v}`)} />
  if (isolated) return <DemoCanvasAssistant siteId={isolated.siteId} canvasId={canvasId} version={version} selection={selection}>{editor}</DemoCanvasAssistant>
  return <CanvasScreenWithAssistant canvasId={canvasId} version={version} editorRef={editorRef} selection={selection}>
    {editor}
  </CanvasScreenWithAssistant>
}