import { workspacePlayback } from '@/lib/canvas/media/workspace-media-playback'
import { downloadWorkspaceImage, readWorkspaceImages, sameWorkspaceImage } from '@/lib/canvas/media/workspace-images'

export const GET = workspacePlayback({
  kind: 'image', read: readWorkspaceImages, download: downloadWorkspaceImage, same: sameWorkspaceImage,
})