'use client'

import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { v4 as uuid } from 'uuid'
import { EmbeddedRobotsApp } from '@/app/robots/EmbeddedRobotsApp'
import { prepareEditorHint, type CanvasChatHost } from '@/app/robots/canvas-chat-context'
import type { CanvasEditorHandle, CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import { Button } from '@/app/components/ui/button'
import { useCanvasFeatures } from '@/app/canvas/use-canvas-features'
import { requestsSpeech, useTranscriptionConfirmation } from './use-transcription-confirmation'

export function CanvasEditorAssistant({ owner, editorRef, canvasId, version, selection, contextual }: {
  owner: { actorId: string; siteId: string }; editorRef: RefObject<CanvasEditorHandle | null>
  canvasId: string; version?: number; selection: CanvasEditorSelection | null; contextual: boolean
}) {
  const [session] = useState(() => uuid())
  const transcription = useCanvasFeatures().transcription === true
  const { confirm, dialog } = useTranscriptionConfirmation(JSON.stringify([owner.actorId,owner.siteId,canvasId,version,contextual,transcription]),transcription)
  const [omit, setOmit] = useState(false)
  const omitRef = useRef(omit)
  useLayoutEffect(() => { omitRef.current = omit }, [omit])
  // Stable for this binding, including while a flush publishes a new revision.
  // Losing and regaining the feature creates a new host, invalidating in-flight reads.
  const host = useMemo<CanvasChatHost>(() => ({
    prepare: async message => contextual ? prepareEditorHint(editorRef.current, canvasId, version, omitRef.current,
      requestsSpeech(message ?? '') ? confirm : undefined) : undefined,
    current: hint => {
      if (!contextual) return !hint
      const editor = editorRef.current, resource = editor?.getSelection()?.hint.resource
      return !!hint && !!editor && !editor.isDirty() && resource?.kind === 'canvas' &&
        resource.id === hint.canvas_id && resource.version === hint.version
    },
    receive: receipt => { if (contextual && receipt.canvas_id === canvasId && version === undefined) editorRef.current?.receiveReceipt(receipt) },
  }), [canvasId, version, contextual, editorRef, confirm])
  return <div className="relative h-full min-h-0">
    {dialog}
    {!contextual && <div role="status" className="pointer-events-none absolute inset-x-10 top-3 z-20 text-center text-xs text-muted-foreground">
      General Help only. Canvas access is unavailable for Robots.
    </div>}
    {contextual && !!selection?.hint.selection.length && <div className="pointer-events-none absolute inset-x-10 top-0 z-20 flex h-[var(--workspace-header-height,64px)] items-center justify-center">
      <Button type="button" size="sm" variant="ghost" aria-pressed={!omit} className="pointer-events-auto h-8 min-w-0 text-xs"
        title="Include or omit the selected objects and playhead in your next Ask" onClick={() => setOmit(v => !v)}>
        <span className="truncate">{omit ? 'Selection omitted' : `Using selection: ${selection.label ?? 'Selected objects'}`}</span>
      </Button>
    </div>}
    <EmbeddedRobotsApp screen="canvasEditor" owner={owner} session={session} canvasHost={host} conversationKey={canvasId} />
  </div>
}