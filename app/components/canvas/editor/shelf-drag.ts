import { useRef, useState, type DragEvent } from 'react'
import type { CanvasLayerInsertion } from '@/lib/canvas/document'
import type { CanvasBinAsset } from '@/lib/canvas/source-formats'

export type ShelfLayer = Omit<CanvasLayerInsertion, 'id'>
export type RecordingKind = 'audio' | 'video'
export type ShelfItem = { type: 'layer'; layer: ShelfLayer } | { type: 'asset'; asset: CanvasBinAsset } | { type: 'recording'; kind: RecordingKind } | { type: 'custom' } | { type: 'image' }
export type ShelfDragStart = (event: DragEvent<HTMLButtonElement>, item: ShelfItem) => void
export type ShelfPlacement = Pick<CanvasLayerInsertion, 'x' | 'y' | 'inMs'>
export const shelfDragType = 'application/x-canvas-shelf-item'

/** The browser carries only a single-use handle. Markup and asset references never
 * come from a drop (including drops from another editor, tab, or application). */
export function useShelfDrag(editable: boolean) {
  const active = useRef<{ token: string; item: ShelfItem } | null>(null)
  const [dragging, setDragging] = useState(false)

  const startDrag: ShelfDragStart = (event, item) => {
    if (!editable) { event.preventDefault(); return }
    const token = crypto.randomUUID()
    event.dataTransfer.setData(shelfDragType, token)
    event.dataTransfer.effectAllowed = 'copy'
    active.current = { token, item }; setDragging(true)
  }
  function endDrag() { active.current = null; setDragging(false) }
  function takeDrop(token: string) {
    const drag = active.current
    endDrag()
    return editable && drag && drag.token === token ? drag.item : null
  }
  return { dragging: editable && dragging, startDrag, endDrag, takeDrop }
}