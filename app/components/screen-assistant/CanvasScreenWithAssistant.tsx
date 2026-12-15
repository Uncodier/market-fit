'use client'

import type { ReactNode, RefObject } from 'react'
import type { CanvasEditorHandle, CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import type { CanvasReceipt } from '@/lib/canvas/contracts'
import { ScreenWithAssistant } from './ScreenWithAssistant'
import { useCanvasEditorAssistantAccess, useScreenAssistantAccess } from './use-screen-assistant-access'
import { AssistantLayout } from './AssistantLayout'
import { CanvasEditorAssistant } from './CanvasEditorAssistant'
import type { ScreenAssistantAdapter } from './contract'
import { TopBarPrimaryActions } from '@/app/components/navigation/topbar-primary-actions'
import { Button } from '@/app/components/ui/button'
import { Bot } from '@/app/components/ui/icons'
import { openScreenAssistant } from './help-event'

export function CanvasScreenWithAssistant({ canvasId, version, editorRef, selection, children }: {
  canvasId: string; version?: number; editorRef: RefObject<CanvasEditorHandle | null>; selection: CanvasEditorSelection | null; children: ReactNode
}) {
  const access = useCanvasEditorAssistantAccess()
  const matches = selection?.hint.screen_key === 'canvases' && selection.hint.resource.kind === 'canvas' && selection.hint.resource.id === canvasId &&
    (version === undefined || version === selection.hint.resource.version)
  const adapter: ScreenAssistantAdapter | null = access?.contextual && matches ? {
    binding: { ...access.scope, screen: 'canvases', resourceId: canvasId, pinnedVersion: version, readOnly: selection.readOnly }, selection,
    freezeBeforeSend: async () => {
      const editor = editorRef.current, frozen = editor?.getSelection()
      if (!editor || !frozen) throw new Error('Canvas selection is unavailable. Select the object again.')
      return editor.flushSelection(frozen)
    },
    onReceipt: receipt => editorRef.current?.receiveReceipt(receipt),
  } : null
  const key = access ? JSON.stringify([access.scope.actorId, access.scope.siteId, canvasId, version ?? 'head']) : null
  return <AssistantLayout hideToggle paneKey={key} defaultPaired={access?.contextual} body={<CanvasEditorAssistant adapter={adapter} />}>
    {key && <TopBarPrimaryActions><Button type="button" variant="outline" size="sm" className="gap-1.5" aria-label="Assistant" title="Open Robots assistant"
      onClick={event => openScreenAssistant(event.currentTarget)}><Bot size={16} /><span className="hidden sm:inline">Assistant</span></Button></TopBarPrimaryActions>}
    {children}
  </AssistantLayout>
}

export function CanvasCollectionWithAssistant({ children, onReceipt }: { children: ReactNode; onReceipt?: (receipt: CanvasReceipt) => void }) {
  const scope = useScreenAssistantAccess('canvases')
  return <ScreenWithAssistant hideToggle fill adapter={scope && {
    binding: { ...scope, screen: 'canvases', resourceId: null }, selection: null, freezeBeforeSend: async () => null, onReceipt,
  }}>{children}</ScreenWithAssistant>
}