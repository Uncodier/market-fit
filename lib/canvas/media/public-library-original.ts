import { parsePublicStorageObject } from '../public-preview-url'
import { maxCanvasImageBytes, maxCanvasVideoBytes } from '../source-formats'

const formats = {
  png: { mime: 'image/png', ext: 'png' }, jpg: { mime: 'image/jpeg', ext: 'jpg' }, jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  webp: { mime: 'image/webp', ext: 'webp' }, mp4: { mime: 'video/mp4', ext: 'mp4' }, m4v: { mime: 'video/mp4', ext: 'mp4' },
  webm: { mime: 'video/webm', ext: 'webm' },
} as const

/** Eligibility for a public asset's stored file_path, not its display preview.
 * Import must still reject redirects and verify the actual bytes and length. */
export function publicLibraryOriginal(filePath: unknown, fileType: unknown, fileSize: unknown) {
  if (typeof fileType !== 'string') return null
  const object = parsePublicStorageObject(filePath)
  // Require the literal origin and canonical segments, not a spelling that
  // URL parsing normalizes (such as an explicit :443) or an encoded bucket.
  if (!object || object.url.href !== filePath ||
      `/${object.parts.map(encodeURIComponent).join('/')}` !== object.url.pathname) return null

  const suffix = /\.([a-z0-9]+)$/i.exec(object.parts.at(-1)!)?.[1].toLowerCase()
  if (!suffix || !Object.hasOwn(formats, suffix)) return null
  const format = formats[suffix as keyof typeof formats], type = fileType.split(';', 1)[0].trim().toLowerCase()
  const kind = format.mime.startsWith('image/') ? 'image' : 'video'
  if (type !== format.mime && type !== kind) return null
  const maxBytes = kind === 'image' ? maxCanvasImageBytes : maxCanvasVideoBytes
  if (fileSize !== null && (typeof fileSize !== 'number' || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > maxBytes)) return null
  return { ...format, url: object.url.href, size: fileSize, maxBytes }
}