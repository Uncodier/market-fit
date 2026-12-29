'use client'

import { useMemo, useState, type ReactNode, type RefObject } from 'react'
import { v4 as uuid } from 'uuid'
import type { CanvasEditorHandle, CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import type { CanvasReceipt } from '@/lib/canvas/contracts'
import { EmbeddedRobotsApp } from '@/app/robots/EmbeddedRobotsApp'
import { useCanvasEditorAssistantAccess } from './use-screen-assistant-access'
import { AssistantLayout } from './AssistantLayout'
import { CanvasEditorAssistant } from './CanvasEditorAssistant'
import { canvasControlTheme } from './pane-control-styles'

export function CanvasScreenWithAssistant({ canvasId, version, editorRef, selection, children }: {
  canvasId: string; version?: number; editorRef: RefObject<CanvasEditorHandle | null>; selection: CanvasEditorSelection | null; children: ReactNode
}) {
  const access = useCanvasEditorAssistantAccess()
  const matches = selection?.hint.screen_key === 'canvases' && selection.hint.resource.kind === 'canvas' && selection.hint.resource.id === canvasId &&
    (version === undefined || version === selection.hint.resource.version)
  const key = access ? JSON.stringify([access.scope.actorId, access.scope.siteId, canvasId, version ?? 'head']) : null
  return <AssistantLayout hideToggle paneKey={key} paneClassName={canvasControlTheme} defaultPaired={access?.contextual}
    body={access && <CanvasEditorAssistant owner={access.scope} contextual={access.contextual} editorRef={editorRef}
      canvasId={canvasId} version={version} selection={matches ? selection : null} />}>
    {children}
  </AssistantLayout>
}

export function CanvasCollectionWithAssistant({ children, onReceipt }: { children: ReactNode; onReceipt?: (receipt: CanvasReceipt) => void }) {
  const scope = useCanvasEditorAssistantAccess()?.scope
  const [session] = useState(() => uuid())
  const host = useMemo(() => ({ prepare: async () => undefined, current: () => true, receive: onReceipt }), [onReceipt])
  return <AssistantLayout hideToggle fill paneKey={scope ? JSON.stringify([scope.actorId, scope.siteId]) : null}
    body={scope && <EmbeddedRobotsApp screen="canvases" conversationKey="collection" owner={scope} session={session} canvasHost={host} />}>{children}</AssistantLayout>
}