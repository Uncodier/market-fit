import { useSyncExternalStore } from 'react'
import { copyCanvasClip, pasteCanvasClip, splitCanvasClip, type CanvasClip } from '@/lib/canvas/clip-operations'
import { parseCanvasDocument, type CanvasLayer } from '@/lib/canvas/document'
import type { CanvasClock } from './clock'
import type { CanvasDraftSession } from './draft-session'

// In-memory only: survives Canvas navigation in this tab, never writes private
// markup or asset references to browser storage or the system clipboard.
let clipboard: {scope: string; clip: CanvasClip} | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const empty = () => null

export function useClipTransfer({scope,session,clock,selected,select,allowed}: {
  scope: string | null; session: CanvasDraftSession; clock: CanvasClock; selected?: CanvasLayer;
  select: (id: string) => void; allowed: boolean;
}) {
  const clip = useSyncExternalStore(subscribe,() => scope && clipboard?.scope === scope ? clipboard.clip : null,empty)
  const current = () => {
    if (!allowed || !session.editable) throw new Error('This Canvas is not editable right now.')
    session.commitBuffer()
    return parseCanvasDocument(session.getState().source)
  }
  return {
    canCopy: !!scope && allowed && !!selected?.editable,
    canPaste: allowed && !!clip,
    split() {
      if (!selected) return
      const doc = current(), id = crypto.randomUUID()
      const {time,playing} = clock.get()
      if (playing) throw new Error('Pause playback before splitting the clip.')
      session.edit(splitCanvasClip(doc,selected.id,time,id),doc.source)
      select(id)
    },
    copy() {
      if (!scope || !selected) return
      const doc = current()
      clipboard = {scope,clip:copyCanvasClip(doc,selected.id)}
      listeners.forEach(notify=>notify())
    },
    paste() {
      if (!clip) return
      const doc = current(), id = crypto.randomUUID()
      const {time,playing} = clock.get()
      if (playing) throw new Error('Pause playback before pasting the clip.')
      session.edit(pasteCanvasClip(doc,clip,time,id),doc.source)
      select(id)
    },
  }
}