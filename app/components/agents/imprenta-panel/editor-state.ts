import { useCallback, useEffect, useMemo, useState } from 'react'
import type { InstanceNode } from '@/app/types/instance-nodes'
import { useImprentaEditorFocus } from './editor-focus'
import { CanvasCardSession } from './canvas-card-session'

function createPromptDrafts(scope?: string) {
  const drafts = new Map<string, string>()
  return {
    scope,
    get: (id: string) => drafts.get(id),
    set: (id: string, text: string) => { drafts.set(id, text) },
    saved: (id: string, text: string) => { if (drafts.get(id) === text) drafts.delete(id) },
    prune(ids: Set<string>) { for (const id of drafts.keys()) if (!ids.has(id)) drafts.delete(id) },
  }
}

export function useImprentaEditorState(instanceId: string | undefined, nodes: InstanceNode[], actor?: string, siteId?: string | null) {
  const focusedEditorNodeId = useImprentaEditorFocus(instanceId)
  const canvasCards = useMemo(() => new CanvasCardSession(actor, siteId, instanceId), [actor, siteId, instanceId])
  const promptDrafts = useMemo(() => createPromptDrafts(canvasCards.instance), [canvasCards])
  const [selection, setSelection] = useState<{ scope: CanvasCardSession; nodeId: string } | null>(null)
  const activeEditorNodeId = selection && selection.scope === canvasCards
    && nodes.some(node => node.id === selection.nodeId) ? selection.nodeId : null
  const activateEditor = useCallback((nodeId: string | null) => {
    // Native canvas pointerdown prevents focus changes; commit an uncontrolled
    // prompt before swapping cards. Drafts also survive a failed save/remount.
    const focused = typeof document !== 'undefined' ? document.activeElement : null
    if (focused instanceof HTMLElement && focused.closest('[data-imprenta-editor], [data-imprenta-editable-node]')) focused.blur()
    canvasCards.beforeSwitch(nodeId, () => {
      setSelection(nodeId ? { scope: canvasCards, nodeId } : null)
      if (!nodeId && typeof document !== 'undefined') document.querySelector<HTMLButtonElement>('[data-imprenta-node-picker]')?.focus({ preventScroll: true })
    })
  }, [canvasCards])
  useEffect(() => {
    const ids = new Set(nodes.map(node => node.id))
    promptDrafts.prune(ids); canvasCards.prune(ids)
  }, [nodes, promptDrafts, canvasCards])
  return { activeEditorNodeId, focusedEditorNodeId, activateEditor, promptDrafts, canvasCards }
}