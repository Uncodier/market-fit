import 'server-only'
import { workspacePlayback } from './workspace-media-playback'
import { downloadWorkspaceVideo, readWorkspaceVideos, sameWorkspaceVideo } from './workspace-videos'

export const readWorkspaceVideo = workspacePlayback({
  kind: 'video', read: readWorkspaceVideos, download: downloadWorkspaceVideo, same: sameWorkspaceVideo,
})