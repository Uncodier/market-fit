import { isWorkspaceImageMime, maxCanvasImageBytes, maxCanvasVideoBytes, uploadTypes, workspaceImageMimes } from '@/lib/canvas/source-formats'
import type { CatalogPage } from './asset-catalog'

const videoInstructions = 'Choose or drop an MP4 or WebM video of up to 16 MiB.'
const imageInstructions = 'Choose a static PNG, JPEG, or WebP image of up to 8 MiB and 16 megapixels.'
const mediaInstructions = `${imageInstructions} ${videoInstructions}`
const videoAccept = 'video/mp4,video/webm,.mp4,.webm'
const mediaAccept = `${workspaceImageMimes.join(',')},.png,.jpg,.jpeg,.webp,${videoAccept}`

export function libraryUploadPolicy(page: Pick<CatalogPage, 'workspace_media_only' | 'video_only'>) {
  // Older catalog servers really do accept only video when the attester is absent.
  const videoOnly = page.video_only === true
  return {
    accept: videoOnly ? videoAccept : page.workspace_media_only ? mediaAccept : uploadTypes,
    instructions: videoOnly ? videoInstructions : page.workspace_media_only ? mediaInstructions : undefined,
    validate(file: File) {
      const mime = file.type.toLowerCase().split(';', 1)[0].trim()
      const unspecified = !mime || mime === 'application/octet-stream'
      const image = isWorkspaceImageMime(mime) || unspecified && /\.(png|jpe?g|webp)$/i.test(file.name)
      const video = ['video/mp4','video/x-m4v','video/webm'].includes(mime) || unspecified && /\.(mp4|m4v|webm)$/i.test(file.name)
      if (videoOnly && !video) return videoInstructions
      if (page.workspace_media_only && !image && !video) return mediaInstructions
      if (image && (!file.size || file.size > maxCanvasImageBytes)) return imageInstructions
      if (video && (!file.size || file.size > maxCanvasVideoBytes)) return videoInstructions
      return !file.size || file.size > 104857600 ? 'Choose a non-empty file of at most 100 MiB.' : null
    },
  }
}