/** @jest-environment node */
import { assetKind, identifyCanvasUpload } from '@/lib/canvas/source-formats'

test('recognizes supported file signatures, not attacker-chosen MIME labels',()=>{
  expect(identifyCanvasUpload(Buffer.from('wOF2abcd'),'text/plain')).toEqual({mime:'font/woff2',ext:'woff2'})
  expect(identifyCanvasUpload(Buffer.from('<html lang="en">'), 'image/png')).toEqual({mime:'application/octet-stream',ext:'bin'})
  expect(identifyCanvasUpload(Buffer.from('RIFF0000WAVE'),'video/mp4').mime).toBe('audio/wav')
  expect(assetKind('application/javascript')).toBe('file'); expect(assetKind('image/svg+xml')).toBe('svg')
})