/** @jest-environment node */
import { parseScreenContextHint } from '@/lib/canvas/screen-context'
import { resolveCanvasSelection } from '@/lib/canvas/resolve-selection'

const id = '550e8400-e29b-41d4-a716-446655440000'
const input = { schema_version: 1, screen_key: 'canvases', resource: { kind: 'canvas', id, version: 4 },
  selection: [{ kind: 'layer', id: 'title' }], view: { mode: 'design', playhead_ms: 1250 } }
const inner = '<b data-element-id="word">Sun</b>'
const source = `<main class="cv-stage"><h2 class="cv-layer cv-text" data-layer-id="title" data-name="Headline" style="--w:100px;font-size:96px">🌞${inner}</h2></main>`

test.each(['canvases', 'contentCreator'])('resolves only the submitted layer in its authorized revision on %s', screen_key => {
  const hint = parseScreenContextHint({ ...input, screen_key, selection: [...input.selection, ...input.selection] })
  expect(resolveCanvasSelection(hint, source, 5000).selection).toEqual([{ kind: 'layer', id: 'title', label: 'Headline', tag: 'h2', properties: { '--w': '100px', 'font-size': '96px' } }])
})

test('validates element ranges using UTF-16 offsets including astral text and refuses stale indices', () => {
  const start = source.indexOf(inner)
  const hint = parseScreenContextHint({ ...input, selection: [{ kind: 'element', layer_id: 'title', source_range: { start, end: start + inner.length } }] })
  expect(resolveCanvasSelection(hint, source, 5000).selection[0]).toMatchObject({ tag: 'b' })
  expect(() => resolveCanvasSelection(hint, ' ' + source, 5000)).toThrow(/cannot be resolved/)
})

test('never guesses a missing/duplicate ID or an out-of-bounds playhead', () => {
  const hint = parseScreenContextHint(input)
  expect(() => resolveCanvasSelection(hint, source.replace('data-layer-id="title"','data-layer-id="other"'), 5000)).toThrow()
  expect(() => resolveCanvasSelection(hint, source.replace('</main>', '<i class="cv-layer" data-layer-id="title"></i></main>'), 5000)).toThrow()
  expect(() => resolveCanvasSelection(hint, source, 1200)).toThrow(/outside/)
})

test('validates payload size, referenced kind, screen, selection count and unknown keys', () => {
  for (const bad of [{ ...input, role: 'owner' }, { ...input, screen_key: 'assets' },
    { ...input, selection: Array(17).fill(input.selection[0]) },
    { ...input, selection: Array(16).fill({ kind:'element', layer_id:'界'.repeat(90), id:'界'.repeat(90) }) }]) {
    expect(() => parseScreenContextHint(bad)).toThrow()
  }
  const asset = { schema_version: 1, screen_key: 'assets', resource: { kind: 'asset', id }, selection: [{kind:'asset',id}], view: {mode:'library'} }
  expect(parseScreenContextHint(asset)).toEqual(asset)
  expect(() => parseScreenContextHint({ ...asset, selection: [{kind:'asset',id:'b50e8400-e29b-41d4-a716-446655440000'}] })).toThrow()
})