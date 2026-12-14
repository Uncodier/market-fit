'use client'

import type { ReactNode, RefObject } from 'react'
import type { CanvasEditorHandle, CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import type { CanvasReceipt } from '@/lib/canvas/contracts'
import { ScreenWithAssistant } from './ScreenWithAssistant'
import { useScreenAssistantAccess } from './use-screen-assistant-access'

export function CanvasScreenWithAssistant({ canvasId, version, editorRef, selection, children }: {
  canvasId: string; version?: number; editorRef: RefObject<CanvasEditorHandle | null>; selection: CanvasEditorSelection | null; children: ReactNode
}) {
  const scope = useScreenAssistantAccess('canvases')
  const matches = selection?.hint.screen_key === 'canvases' && selection.hint.resource.kind === 'canvas' && selection.hint.resource.id === canvasId &&
    (version === undefined || version === selection.hint.resource.version)
  return <ScreenWithAssistant hideToggle defaultPaired adapter={scope && matches ? {
    binding: { ...scope, screen: 'canvases', resourceId: canvasId, pinnedVersion: version, readOnly: selection.readOnly }, selection,
    freezeBeforeSend: async () => {
      const editor = editorRef.current, frozen = editor?.getSelection()
      if (!editor || !frozen) throw new Error('Canvas selection is unavailable. Select the object again.')
      return editor.flushSelection(frozen)
    },
    onReceipt: receipt => editorRef.current?.receiveReceipt(receipt),
  } : null}>{children}</ScreenWithAssistant>
}

export function CanvasCollectionWithAssistant({ children, onReceipt }: { children: ReactNode; onReceipt?: (receipt: CanvasReceipt) => void }) {
  const scope = useScreenAssistantAccess('canvases')
  return <ScreenWithAssistant hideToggle fill adapter={scope && {
    binding: { ...scope, screen: 'canvases', resourceId: null }, selection: null, freezeBeforeSend: async () => null, onReceipt,
  }}>{children}</ScreenWithAssistant>
}