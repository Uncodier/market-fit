/** @jest-environment node */
import { parseCanvasDocument, reorderCanvasLayerRelative as reorder } from '@/lib/canvas/document'

const stage = (body: string) => `<!doctype html><main class="cv-stage" data-cv-runtime="1" data-width="720" data-height="480" data-duration-ms="5000">${body}</main>`
const layer = (id: string) => `<div class='cv-layer cv-text' data-layer-id='${id}' data-in='100' data-out='900' data-keys='[{ "t":20, "x":30 }]' data-custom="&amp;"><b>🎨 ${id}</b></div>`
const source = (ids: string) => stage([...ids].map((id,i) => `\r\n<!-- slot ${i} --><aside>${i}</aside>\t${layer(id)}`).join(''))

it.each([
  ['a','d','before','bcda'], // bottom to top
  ['a','d','after', 'bcad'],
  ['d','a','before','adbc'],
  ['d','a','after', 'dabc'], // top to bottom
  ['b','c','before','acbd'],
  ['c','b','before','abcd'], // already immediately above
  ['a','b','after', 'abcd'], // already immediately below
  ['b','b','after', 'abcd'],
] as const)('moves %s relative to %s (%s) in display order, preserving exact source slots', (id,target,position,expected) => {
  const original = source('abcd'), doc = parseCanvasDocument(original)
  expect(reorder(doc,id,target,position)).toBe(source(expected))
  expect(doc.source).toBe(original)
  expect(doc.layers.map(l => l.id)).toEqual(['a','b','c','d'])
})

it.each([
  ["data-layer-id='a'", "data-layer-id='a' data-locked='true'"], // source
  ["data-layer-id='d'", "data-layer-id='d' data-locked='true'"], // target
  ["data-layer-id='b'", "data-layer-id='b' data-locked='true'"], // crossed
  ["data-layer-id='c'", "data-layer-id='b'"], // ambiguous crossed layers
  ["data-layer-id='d'", "data-layer-id='a'"], // ambiguous endpoint
  ['data-cv-runtime="1"','data-cv-runtime="2"'],
])('rejects an invalid move without altering the draft: %s → %s', (token,replacement) => {
  const original = source('abcd').replace(token,replacement), doc = parseCanvasDocument(original)
  expect(() => reorder(doc,'a','d','before')).toThrow()
  expect(doc.source).toBe(original)
})

it('validates IDs, position and source index even for a potential no-op', () => {
  const doc = parseCanvasDocument(source('abcd'))
  expect(() => reorder(doc,'a','missing','after')).toThrow()
  expect(() => reorder(doc,'missing','a','before')).toThrow()
  // @ts-expect-error exercise an untyped caller
  expect(() => reorder(doc,'a','a','above')).toThrow(/position/)
  doc.source += '\n'
  expect(() => reorder(doc,'a','a','before')).toThrow(/re-index/i)
})

it('rejects a reorder that would nest a layer inside an unrelated implicitly closed paragraph', () => {
  const doc = parseCanvasDocument(stage(`<p>Caption${layer('a')}${layer('b').replace(/div/g,'span')}`))
  expect(doc.layers.map(l => l.editable)).toEqual([true,true])
  expect(() => reorder(doc,'b','a','after')).toThrow(/ambiguous HTML/)
})