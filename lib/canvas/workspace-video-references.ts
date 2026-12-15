import type { CanvasDocument } from './model-types'
import { workspaceMarkers, workspaceMediaReferences } from './workspace-media-references'

export const workspaceVideoMarker = workspaceMarkers.video
export function workspaceVideoReferences(doc: CanvasDocument) {
  return workspaceMediaReferences(doc).filter(ref => ref.kind === 'video').map(({layer,id,digest}) => ({layer,id,digest}))
}