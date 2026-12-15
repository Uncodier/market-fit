import { getBoundAssistantActions } from '@/app/components/screen-assistant/assistant-actions'
import type { ScreenSelection } from '@/app/components/screen-assistant/contract'

const id = '10000000-0000-4000-8000-000000000001'
const editor = { screen: 'canvases' as const, resourceId: id, readOnly: false }
const selected: ScreenSelection = { label: 'Title', hint: { schema_version: 1, screen_key: 'canvases',
  resource: { kind: 'canvas', id, version: 3 }, selection: [{ kind: 'layer', id: 'title' }], view: { mode: 'design' } } }
const tools = (...args: Parameters<typeof getBoundAssistantActions>) => new Set(getBoundAssistantActions(...args).flatMap(a => a.tools))

test('a collection can search and read accessible revisions, not inspect an implicit selection', () => {
  const library = { ...editor, resourceId: null }
  expect(tools(library, null)).toEqual(new Set(['list_canvases', 'read_canvas']))
  expect(getBoundAssistantActions(library, selected)).toEqual([])
})

test.each(['canvases', 'contentCreator'] as const)('%s gates edits on one included layer in a known editable revision', screen => {
  const binding = { ...editor, screen }, selection = { ...selected, hint: { ...selected.hint, screen_key: screen } }
  expect(tools(binding, selection)).toEqual(new Set(['read_screen_context', 'read_canvas', 'write_on_canvas']))
  for (const restricted of [{ readOnly: true }, { readOnly: undefined }, { pinnedVersion: 3 }]) {
    expect(tools({ ...binding, ...restricted }, selection)).not.toContain('write_on_canvas')
  }
  for (const refs of [[], [{ kind: 'element' as const, id: 'text', layer_id: 'title' }],
    [...selection.hint.selection, { kind: 'layer' as const, id: 'other' }]]) {
    expect(tools(binding, { ...selection, hint: { ...selection.hint, selection: refs } })).not.toContain('write_on_canvas')
  }
  expect(getBoundAssistantActions(binding, selection, true).map(a => a.label)).not.toContain('Inspect the selection')
  expect(tools(binding, selection, true)).not.toContain('write_on_canvas')
  expect(getBoundAssistantActions(binding, null)).toEqual([])
  expect(getBoundAssistantActions({ ...binding, pinnedVersion: 2 }, selection)).toEqual([])
  expect(getBoundAssistantActions({ ...binding, resourceId: 'another-canvas' }, selection)).toEqual([])
})

test('an asset-bound Ask identifies metadata; it cannot open the file, browse the library or edit it', () => {
  const asset = { screen: 'assets' as const, resourceId: id }
  const selection: ScreenSelection = { label: 'Artwork', hint: { schema_version: 1, screen_key: 'assets',
    resource: { kind: 'asset', id }, selection: [{ kind: 'asset', id }], view: { mode: 'library' } } }
  expect(tools(asset, selection)).toEqual(new Set(['read_screen_context']))
  expect(getBoundAssistantActions(asset, selection).map(a => a.label)).toEqual(['Identify this file'])
  expect(getBoundAssistantActions(editor, selection)).toEqual([])
  expect(getBoundAssistantActions(asset, selected)).toEqual([])
})