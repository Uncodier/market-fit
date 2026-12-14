import { copyCanvasClip, pasteCanvasClip, splitCanvasClip } from '@/lib/canvas/clip-operations'
import { escapeAttr, parseCanvasDocument } from '@/lib/canvas/document'
import { sampleCanvasLayer } from '@/lib/canvas/runtime'

const stage = (html = '', duration = 4000) => `<main class="cv-stage" data-width="640" data-height="480" data-duration-ms="${duration}" data-cv-runtime="1">${html}</main>`
const keys = escapeAttr(JSON.stringify([
  { t: 400, y: 90, ease: 'ease-in' }, { t: 1050, x: 240, opacity: .3, ease: 'ease-in-out' },
  { t: 1600, rotate: 80, y: 12, ease: 'ease-out' },
]))
const object = (attrs = '', kind = 'svg', inner = '<svg><circle r="4"/></svg>') =>
  `<div class="cv-layer cv-${kind}" data-layer-id="shape" data-in="100" data-out="1900" ${attrs}>${inner}</div>`

test.each([101, 500, 800, 1150, 1899])('splitting at %ims preserves animation and transitions at each supported millisecond', cut => {
  const original = parseCanvasDocument(stage(`<!-- before -->${object(`data-keys="${keys}" data-enter="fade" data-enter-ms="2100" data-exit="zoom" data-exit-ms="1200"`)}<!-- after -->`))
  const changed = splitCanvasClip(original,'shape',cut,'right')
  const split = parseCanvasDocument(changed)
  expect(split.layers.map(l=>[l.id,l.inMs,l.outMs])).toEqual([['shape',100,cut],['right',cut,1900]])
  expect(changed).toContain('<!-- before -->'); expect(changed).toContain('<!-- after -->')
  for (let t=100;t<1900;t++) {
    const a=sampleCanvasLayer(original.layers[0],t), b=sampleCanvasLayer(split.layers[t<cut?0:1],t)
    for (const p of ['x','y','w','h','rotate','opacity','scale'] as const) expect(b[p]).toBeCloseTo(a[p],3)
    expect(b.visible).toBe(true)
  }
})

test('splitting again and pasting into a different Canvas retain the segment relative to the new playhead', () => {
  const original = parseCanvasDocument(stage(object(`data-keys="${keys}" data-enter="slide-up" data-enter-ms="1800"`)))
  const first = parseCanvasDocument(splitCanvasClip(original,'shape',600,'right'))
  const second = parseCanvasDocument(splitCanvasClip(first,'right',860,'piece'))
  const copied = copyCanvasClip(second,'piece'), destination = parseCanvasDocument(stage())
  const pasted = parseCanvasDocument(pasteCanvasClip(destination,copied,2000,'pasted')).layers[0]
  expect([pasted.id,pasted.inMs,pasted.outMs]).toEqual(['pasted',2000,3040])
  expect(pasted.elements.map(el=>el.tag)).toEqual(['svg','circle'])
  for (const t of [0,45,100,300,900,1039]) {
    const a=sampleCanvasLayer(original.layers[0],860+t), b=sampleCanvasLayer(pasted,2000+t)
    expect(b.x).toBeCloseTo(a.x,3); expect(b.y).toBeCloseTo(a.y,3); expect(b.rotate).toBeCloseTo(a.rotate,3)
  }
  expect(()=>pasteCanvasClip(destination,copied,3000,'no-room')).toThrow('does not fit')
})

test('the right media portion starts at the exact original source offset', () => {
  const doc = parseCanvasDocument(stage(object('data-media-offset-ms="275"','video','')))
  const split = parseCanvasDocument(splitCanvasClip(doc,'shape',1250,'right'))
  expect(split.layers.map(l=>l.mediaOffsetMs)).toEqual([275,1425])
  expect(sampleCanvasLayer(split.layers[1],1400).mediaSeconds).toBe(sampleCanvasLayer(doc.layers[0],1400).mediaSeconds)
})

test('rejects edges, locked source and subtrees with DOM IDs', () => {
  const make = (attrs?:string, inner?:string) => parseCanvasDocument(stage(object(attrs,'svg',inner)))
  expect(()=>splitCanvasClip(make(),'shape',100,'right')).toThrow('inside the clip')
  expect(()=>splitCanvasClip(make(),'shape',1900,'right')).toThrow('inside the clip')
  expect(()=>splitCanvasClip(make('data-locked="true"'),'shape',1000,'right')).toThrow('Unlock')
  const ids=make('', '<svg id="shared"></svg>')
  expect(()=>splitCanvasClip(ids,'shape',1000,'right')).toThrow('DOM IDs')
  expect(()=>copyCanvasClip(ids,'shape')).toThrow('DOM IDs')
})