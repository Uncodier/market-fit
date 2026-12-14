import { parsePublicStorageObject } from '../public-preview-url'
import { maxCanvasVideoBytes } from '../source-formats'

export const maxLibraryVideoBytes = maxCanvasVideoBytes

/** Eligibility for a public asset's stored file_path, not its display preview.
 * Import must still reject redirects and verify the actual bytes and length. */
export function publicLibraryVideoUrl(filePath: unknown, fileType: unknown, fileSize: unknown): string | null {
  if (typeof fileType !== 'string' || (fileSize !== null && (typeof fileSize !== 'number' ||
      !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > maxLibraryVideoBytes))) return null

  const object = parsePublicStorageObject(filePath)
  // Require the literal origin and canonical segments, not a spelling that
  // URL parsing normalizes (such as an explicit :443) or an encoded bucket.
  if (!object || object.url.href !== filePath ||
      `/${object.parts.map(encodeURIComponent).join('/')}` !== object.url.pathname) return null

  const mime = fileType.split(';', 1)[0].trim().toLowerCase()
  const name = object.parts[object.parts.length - 1]
  if (/\.(?:mp4|m4v)$/i.test(name) && (mime === 'video' || mime === 'video/mp4')) return object.url.href
  if (/\.webm$/i.test(name) && (mime === 'video' || mime === 'video/webm')) return object.url.href
  return null
}