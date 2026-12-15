import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { CanvasFrameHandle, FrameTextEvent } from '../CanvasFrame'
import type { CanvasDocument, CanvasLayerPatch } from '@/lib/canvas/model-types'
import { sampleCanvasLayer } from '@/lib/canvas/runtime'
import type { CanvasClock } from './clock'
import type { CanvasDraftSession, FieldBuffer } from './draft-session'

type Edit = { id: string; original: string; value: string; buffer: FieldBuffer }

export function useStageTextEdit({ doc, session, clock, frame, active, layerId, onSelect, patch, report }: {
  doc: CanvasDocument; session: CanvasDraftSession; clock: CanvasClock; frame: RefObject<CanvasFrameHandle | null>
  active: boolean; layerId?: string; onSelect: (id: string) => void
  patch: (id: string, change: CanvasLayerPatch) => void; report: (message: string) => void
}) {
  const current = useRef<Edit | null>(null)
  const [editing, setEditing] = useState<{ id: string; version: number } | null>(null)
  const version = session.getState().version

  useLayoutEffect(() => () => {
    const edit = current.current
    if (edit) { current.current = null; session.clearBuffer(edit.buffer) }
  }, [doc, session])
  // Do not leave a stale field after a source, mode or selection change.
  useLayoutEffect(() => {
    const edit = current.current
    if (edit && (!active || edit.id !== layerId)) edit.buffer.cancel()
    else if (!edit) setEditing(null)
  }, [doc, active, layerId])

  function finish(edit: Edit) {
    if (current.current !== edit) return
    current.current = null
    frame.current?.closeText(edit.id)
    session.clearBuffer(edit.buffer)
    setEditing(null)
  }

  function start(id: string) {
    const layer = doc.layers.find(l => l.id === id)
    if (current.current || !active || !session.editable || !layer?.editable || layer.locked ||
        layer.kind !== 'text' || layer.text === null || !sampleCanvasLayer(layer,clock.get().time).visible) return
    try { session.commitBuffer() }
    catch (e) { report(e instanceof Error ? e.message : 'Cannot apply the pending edit.'); return }
    if (session.getState().source !== doc.source || !frame.current?.openText(id)) return
    clock.pause(); onSelect(id)
    const edit: Edit = { id, original: layer.text, value: layer.text, buffer: {
      apply() {
        if (current.current !== edit) return
        if (edit.value !== edit.original) patch(id,{text:edit.value})
        finish(edit)
      },
      cancel: () => finish(edit),
    } }
    current.current = edit; setEditing({ id, version })
  }

  function receive(id: string, kind: FrameTextEvent, text?: string) {
    const edit = current.current
    if (!edit || edit.id !== id || !active || !session.editable) return
    if (kind === 'text-cancel' || kind === 'text-overflow' || kind === 'text-unavailable') {
      finish(edit)
      if (kind === 'text-overflow') report('Canvas source exceeds 256 KiB.')
      if (kind === 'text-unavailable') report('Edit this text in Source to preserve its formatting.')
      return
    }
    if (text === undefined) return
    edit.value = text
    try {
      if (text === edit.original) session.clearBuffer(edit.buffer)
      else session.setBuffer(edit.buffer)
      if (kind === 'text-commit') edit.buffer.apply()
    } catch (e) { report(e instanceof Error ? e.message : 'Cannot apply the text edit.') }
  }

  // A save already in flight may advance the revision without changing this draft.
  return { editing: editing?.id, version: editing?.version ?? version, start, receive }
}