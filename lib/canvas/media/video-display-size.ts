import { maxCanvasVideoBytes } from '../source-formats'
import { validVideoSize, type CanvasVideoSize } from '../video-size'

type Element = { type: number; start: number; end: number }
type Range = Pick<Element, 'start' | 'end'>
const invalid = (): never => { throw new Error('Unsupported video metadata.') }

/** Read only structural metadata in an already bounded byte view. Never scan
 * encoded frames, decompress, execute a tool, or resolve a container URL. */
export function videoDisplaySize(bytes: Uint8Array, mime: string): CanvasVideoSize | null {
  if (!bytes.length || bytes.length > maxCanvasVideoBytes) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const file = { start: 0, end: bytes.length }
  let budget = 4096

  function* boxes(range: Range): Generator<Element> {
    for (let pos = range.start; pos < range.end;) {
      if (--budget < 0 || pos + 8 > range.end) invalid()
      let size = view.getUint32(pos), header = 8
      const type = view.getUint32(pos + 4)
      if (size === 1) {
        if (pos + 16 > range.end || view.getUint32(pos + 8) !== 0) invalid()
        size = view.getUint32(pos + 12); header = 16
      } else if (size === 0) size = range.end - pos
      if (size < header || size > range.end - pos) invalid()
      yield { type, start: pos + header, end: pos + size }; pos += size
    }
  }
  const box = (parent: Range, type: number) => {
    for (const el of boxes(parent)) if (el.type === type) return el
    return undefined
  }
  function mp4() {
    const moov = box(file, 0x6d6f6f76)
    if (!moov) return null
    for (const trak of boxes(moov)) {
      if (trak.type !== 0x7472616b) continue
      const tkhd = box(trak, 0x746b6864), mdia = box(trak, 0x6d646961)
      const hdlr = mdia && box(mdia, 0x68646c72)
      if (!tkhd || !hdlr || hdlr.end - hdlr.start < 12 || view.getUint32(hdlr.start + 8) !== 0x76696465) continue // vide
      const version = bytes[tkhd.start], matrix = tkhd.start + (version === 0 ? 40 : 52)
      if ((version !== 0 && version !== 1) || matrix + 44 > tkhd.end) return null
      if (!(bytes[tkhd.start + 3] & 1)) continue // not an enabled track
      const width = Math.round(view.getUint32(matrix + 36) / 65536), height = Math.round(view.getUint32(matrix + 40) / 65536)
      const a = view.getInt32(matrix), b = view.getInt32(matrix + 4), c = view.getInt32(matrix + 12), d = view.getInt32(matrix + 16)
      // tkhd stores presentation size (which can differ from coded size) and
      // the track matrix. Phone footage often uses a 90° or 270° rotation.
      if (!a && !d && Math.abs(b) === 65536 && Math.abs(c) === 65536) return { width: height, height: width }
      return !b && !c && Math.abs(a) === 65536 && Math.abs(d) === 65536 ? { width, height } : null
    }
    return null
  }

  function* elements(range: Range): Generator<Element> {
    for (let pos = range.start; pos < range.end;) {
      if (--budget < 0) invalid()
      const width = (i: number) => Math.clz32(bytes[i]) - 23
      const idWidth = width(pos)
      if (idWidth > 4 || pos + idWidth >= range.end) invalid()
      let type = 0
      for (let i = 0; i < idWidth; i++) type = type * 256 + bytes[pos++]
      const lenWidth = width(pos)
      if (lenWidth > 8 || pos + lenWidth > range.end) invalid()
      const mask = 0xff >> lenWidth
      let size = bytes[pos++] & mask, unknown = size === mask
      for (let i = 1; i < lenWidth; i++) {
        unknown = unknown && bytes[pos] === 255
        size = size * 256 + bytes[pos++]
      }
      // Live WebM recordings commonly omit the segment (or cluster) length.
      if (unknown && (type === 0x18538067 || type === 0x1f43b675)) size = range.end - pos
      else if (unknown || size > range.end - pos) invalid()
      yield { type, start: pos, end: pos + size }; pos += size
    }
  }
  function uint(el: Element) {
    if (el.end - el.start < 1 || el.end - el.start > 8) invalid()
    let value = 0
    for (let i = el.start; i < el.end; i++) value = value * 256 + bytes[i]
    return Number.isSafeInteger(value) ? value : invalid()
  }
  function webm() {
    if (bytes.length < 4 || view.getUint32(0) !== 0x1a45dfa3) return null
    for (const segment of elements(file)) if (segment.type === 0x18538067) {
      for (const tracks of elements(segment)) if (tracks.type === 0x1654ae6b) {
        for (const entry of elements(tracks)) if (entry.type === 0xae) {
          let video: Element | undefined, trackType = 0, enabled = true
          for (const el of elements(entry)) {
            if (el.type === 0xe0) video = el
            if (el.type === 0x83) trackType = uint(el)
            if (el.type === 0xb9) enabled = !!uint(el)
          }
          if (trackType !== 1 || !enabled || !video) continue
          let w = 0, h = 0, cropX = 0, cropY = 0, displayW: number | undefined, displayH: number | undefined, unit = 0
          for (const el of elements(video)) {
            switch (el.type) {
              case 0xb0: w = uint(el); break
              case 0xba: h = uint(el); break
              case 0x54cc: case 0x54dd: cropX += uint(el); break
              case 0x54aa: case 0x54bb: cropY += uint(el); break
              case 0x54b0: displayW = uint(el); break
              case 0x54ba: displayH = uint(el); break
              case 0x54b2: unit = uint(el); break
            }
          }
          if (!validVideoSize({ width: w, height: h }) || w <= cropX || h <= cropY) return null
          if (unit === 0) return { width: displayW ?? w - cropX, height: displayH ?? h - cropY }
          return unit <= 3 && displayW && displayH ? { width: Math.round((h - cropY) * displayW / displayH), height: h - cropY } : null
        }
        return null
      }
    }
    return null
  }
  try {
    const size = mime === 'video/mp4' ? mp4() : mime === 'video/webm' ? webm() : null
    return size && validVideoSize(size) ? size : null
  } catch { return null }
}