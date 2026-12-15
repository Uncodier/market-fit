/** @jest-environment node */
import { videoDisplaySize } from '@/lib/canvas/media/video-display-size'
import { videoPlacement } from '@/lib/canvas/video-size'
import { createCanvasStarter, editCanvasLayer, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { portraitClip } from './portrait-video-fixture'
import { redClip } from './workspace-video-journey-fixture'

const size = (width: number, height: number) => ({ width, height })
const stage = size(1920, 1080)

test('uses actual video track presentation dimensions, skipping the audio track', () => {
  expect(videoDisplaySize(portraitClip, 'video/mp4')).toEqual(size(48, 80))
  expect(videoDisplaySize(redClip, 'video/webm')).toEqual(size(32, 24))
  const rotated = Buffer.from(portraitClip), tag = rotated.indexOf('tkhd'), matrix = tag + 4 + 40
  expect(rotated.readUInt8(tag + 4)).toBe(0)
  // An orthogonal phone display matrix rotates the presentation pixels, not the stage.
  for (const [offset, value] of [[0, 0], [4, 65536], [12, -65536], [16, 0]]) rotated.writeInt32BE(value, matrix + offset)
  expect(videoDisplaySize(rotated, 'video/mp4')).toEqual(size(80, 48))
})

test('ignores oversized, corrupt, ambiguous or missing metadata instead of trusting payload substrings', () => {
  const text = Buffer.from('moovtrak.tkhdvide======TracksWidthHeight')
  for (const mime of ['video/mp4', 'video/webm']) expect(videoDisplaySize(text, mime)).toBeNull()
  const oversized = Buffer.from(portraitClip), matrix = oversized.indexOf('tkhd') + 4 + 40
  for (const offset of [36, 40]) oversized.writeUInt32BE(8192 * 65536, matrix + offset)
  expect(videoDisplaySize(oversized, 'video/mp4')).toBeNull()
  const filled = Buffer.alloc(8*4100)
  for (let i=0; i<filled.length; i+=8) filled.writeUInt32BE(8, i)
  expect(videoDisplaySize(Buffer.concat([filled, portraitClip]), 'video/mp4')).toBeNull()
  expect(videoDisplaySize(redClip.subarray(0, 32), 'video/webm')).toBeNull()
  expect(videoDisplaySize(Buffer.concat([redClip, Buffer.alloc(16*1048576)]), 'video/webm')).toBeNull()
})

test.each([
  [size(720, 1280), stage, { x: 656.25, y: 0, width: 607.5, height: 1080 }],
  [size(1920, 1080), size(720,1280), { x: 0, y: 437.5, width: 720, height: 405 }],
  [size(32, 32), size(100, 80), { x: 34, y: 24, width: 32, height: 32 }],
  [null, stage, { x: 0, y: 0, ...stage }],
] as const)('fits only oversized videos with one factor; no upscaling and no guessed native size', (native, bounds, expected) => {
  expect(videoPlacement(bounds, native)).toEqual(expected)
})

test('a new drop keeps its requested stage position and timing, preserving formerly resized clips', () => {
  const insert = (source: string, id: string, x?: number, y?: number) => {
    const doc = parseCanvasDocument(source), placed = videoPlacement(doc, size(48, 80), { x, y })
    return insertCanvasLayer(doc, { id, kind: 'video', ...placed, inMs: 455 })
  }
  const original = parseCanvasDocument(insert(createCanvasStarter({title:'Geometry'}), 'old'))
  const resized = editCanvasLayer(original, 'old', { x:-40, w:123, h:45 })
  const next = parseCanvasDocument(insert(resized, 'new', 1800, 1000))
  expect(next.layers.at(-2)).toMatchObject({ id:'old', x:-40, w:123, h:45 })
  expect(next.layers.at(-1)).toMatchObject({ id:'new', x:1800, y:1000, w:48, h:80, inMs:455 })
})