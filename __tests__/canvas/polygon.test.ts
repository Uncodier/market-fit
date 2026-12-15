import { createCanvasStarter, editCanvasLayer, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { canvasPolygon, canvasTriangle, polygonPoints } from '@/lib/canvas/polygon'
import { canvasCircle, canvasPresetShape } from '@/lib/canvas/preset-shape'
import { projection } from '@/lib/canvas/projection'

const starter = parseCanvasDocument(createCanvasStarter({ title: 'Shapes' }))
const triangle = parseCanvasDocument(insertCanvasLayer(starter, {
  id: 'shape', kind: 'svg', name: 'Triangle', html: canvasTriangle, inMs: 500, x: 80, y: 120, width: 160, height: 160,
}))
const shape = triangle.layers.at(-1)!

test('edits only the generated polygon points and keeps the shape selectable as a layer', () => {
  expect(canvasPolygon(triangle, shape)?.sides).toBe(3)
  expect(editCanvasLayer(triangle, shape.id, { polygonSides: 3 })).toBe(triangle.source)
  const source = editCanvasLayer(triangle, shape.id, { polygonSides: 7 })
  expect(source).toBe(triangle.source.replace(polygonPoints(3), polygonPoints(7)))
  const doc = parseCanvasDocument(source), layer = doc.layers.at(-1)!
  expect(canvasPolygon(doc, layer)?.sides).toBe(7)
  expect(layer).toMatchObject({ id: shape.id, x: 80, y: 120, w: 160, h: 160, inMs: 500, outMs: shape.outMs })
  expect(projection(doc, true).html).toContain(`<polygon points="${polygonPoints(7)}"`)
})

test.each([0, 2, 4.5, 65, NaN, Infinity])('invalid sides (%s) do not change the source', polygonSides => {
  expect(() => editCanvasLayer(triangle, shape.id, { polygonSides })).toThrow('Enter a whole number from 3 to 64.')
})

test('recoloring a generated polygon preserves recognition, points and source bytes outside its fill', () => {
  const source = editCanvasLayer(triangle, shape.id, { shapeFill: '#38bdf880' })
  expect(source).toBe(triangle.source.replace('fill="#f7b767"', 'fill="#38bdf880"'))
  const doc = parseCanvasDocument(source)
  expect(canvasPresetShape(doc, doc.layers.at(-1)!)).toMatchObject({type:'polygon', sides:3, fill:'#38bdf880'})
  expect(projection(doc, true).html).toContain(`points="${polygonPoints(3)}" fill="#38bdf880"`)
  expect(editCanvasLayer(doc, shape.id, { polygonSides: 5 })).toBe(source.replace(polygonPoints(3), polygonPoints(5)))
  expect(() => editCanvasLayer(triangle, shape.id, { shapeFill:'url(#gradient)' })).toThrow('Unsupported shape fill')
})

test('recognizes original Circle blocks by structure rather than display name', () => {
  const source = insertCanvasLayer(starter, {id:'circle', kind:'svg', name:'Badge', html:canvasCircle})
  const doc = parseCanvasDocument(source), circle = doc.layers.at(-1)!
  expect(canvasPresetShape(doc, circle)).toMatchObject({type:'circle', fill:'#f7b767'})
  const edited = parseCanvasDocument(editCanvasLayer(doc, circle.id, {shapeFill:'transparent'}))
  expect(edited.source).toBe(source.replace('fill="#f7b767"', 'fill="transparent"'))
  expect(projection(edited, true).html).toContain('<circle cx="50" cy="50" r="44" fill="transparent">')
  const custom = parseCanvasDocument(source.replace('r="44"', 'r="40"'))
  expect(canvasPresetShape(custom, custom.layers.at(-1)!)).toBeUndefined()
  expect(() => editCanvasLayer(custom, circle.id, {shapeFill:'red'})).toThrow('Unsupported shape fill')
})

test('the polygon edit refuses locked layers and SVG authored outside the preset', () => {
  const locked = parseCanvasDocument(editCanvasLayer(triangle, shape.id, { locked: true }))
  expect(() => editCanvasLayer(locked, shape.id, { polygonSides: 6 })).toThrow('Unlock the layer before editing.')
  for (const source of [triangle.source.replace('data-cv-polygon="1" ', ''), triangle.source.replace('<polygon ', '<polygon stroke="black" ')]) {
    const authored = parseCanvasDocument(source)
    expect(canvasPolygon(authored, authored.layers.at(-1)!)).toBeUndefined()
    expect(() => editCanvasLayer(authored, shape.id, { polygonSides: 6 })).toThrow('This SVG is not an editable polygon.')
    expect(projection(authored, true).html).toMatch(/<polygon [^>]*data-cv-e=/)
  }
})