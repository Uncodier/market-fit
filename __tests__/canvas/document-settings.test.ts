import { createCanvasStarter, editCanvasSettings, parseCanvasDocument } from '@/lib/canvas/document'
import { frameAudioGain } from '@/lib/canvas/frame-document'

const source = createCanvasStarter({ title: 'Canvas settings', width: 1200, height: 600, duration_ms: 4000 })

test('updates only stage attributes and preserves layer geometry and timing', () => {
  const original = parseCanvasDocument(source)
  const edited = editCanvasSettings(original, { width: 600, height: 400, masterVolume: 60, audioFadeInMs: 1000, audioFadeOutMs: 500 })
  expect(edited).toBe(source.replace('data-width="1200" data-height="600"', 'data-width="600" data-height="400"')
    .replace('data-fps="30">', 'data-fps="30" data-master-volume="60" data-audio-fade-in-ms="1000" data-audio-fade-out-ms="500">'))
  const doc = parseCanvasDocument(edited)
  expect(doc).toMatchObject({ width: 600, height: 400, masterVolume: 60, audioFadeInMs: 1000, audioFadeOutMs: 500 })
  expect(doc.layers.map(({ x, y, w, h, inMs, outMs }) => [x, y, w, h, inMs, outMs]))
    .toEqual(original.layers.map(({ x, y, w, h, inMs, outMs }) => [x, y, w, h, inMs, outMs]))
  expect([0, 500, 1000, 3750, 4000].map(time => frameAudioGain(doc, time))).toEqual([0, .3, .6, .3, 0])
  expect(editCanvasSettings(doc, { width: 600 })).toBe(edited)
})

test('defaults old documents to full volume and refuses out-of-range edits', () => {
  const doc = parseCanvasDocument(source)
  expect(frameAudioGain(doc, 0)).toBe(1)
  expect(frameAudioGain(parseCanvasDocument(editCanvasSettings(doc, { masterVolume: 0 })), 2000)).toBe(0)
  for (const patch of [{ width: 0 }, { height: 16385 }, { masterVolume: 101 }, { audioFadeInMs: 4001 }, { audioFadeOutMs: 1.5 }]) {
    expect(() => editCanvasSettings(doc, patch)).toThrow('whole number')
  }
  expect(() => editCanvasSettings(parseCanvasDocument('<p>Unmanaged</p>'), { width: 400 })).toThrow('no editable stage')
})