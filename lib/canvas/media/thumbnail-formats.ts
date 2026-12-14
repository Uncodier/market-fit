export const thumbnailMaxInput = 8 * 1024 * 1024
export const thumbnailFormats = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' } as const

export function canReadThumbnail(mime: string, bytes: number | null) {
  return Object.hasOwn(thumbnailFormats, mime) && bytes !== null && Number.isInteger(bytes) && bytes > 0 && bytes <= thumbnailMaxInput
}