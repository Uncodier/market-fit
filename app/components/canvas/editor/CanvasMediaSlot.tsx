export interface CanvasMediaSlotProps {
  canvasId: string
  version: number
  layerId: string
  onSeek: (timeMs: number) => void
}

/** Read-only integration point for the revision-bound media reference reader.
 * Do not infer a transcript, begin analysis, or request media from an authored URL. */
export {CanvasMediaReferences as CanvasMediaSlot} from '../CanvasMediaReferences'