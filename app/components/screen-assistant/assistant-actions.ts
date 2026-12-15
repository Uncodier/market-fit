import type { ScreenBinding, ScreenSelection } from './contract'

export type AssistantAction = {
  label: string
  detail: string
  prompt: string
  /** Expected tools in this host, not a grant or a client-supplied tool override. */
  tools: readonly string[]
}

// API: src/lib/canvas/assistant/{registry,session,collection,store}.ts.
// These tools are deliberately not registered in the ordinary Robots Help iframe.
const library: AssistantAction[] = [
  { label: 'List saved canvases', detail: 'Show accessible active titles and their latest version numbers.', tools: ['list_canvases'],
    prompt: 'List up to ten active canvases I can access. Show each title and its latest saved version number.' },
  { label: 'Find a composition by title', detail: 'Search the library, then inspect a composition you choose.', tools: ['list_canvases', 'read_canvas'],
    prompt: 'Ask me for a title to search for in the Canvas library. If more than one composition matches, let me choose. Read the matching saved version and describe its structure without changing it.' },
]

const asset: AssistantAction[] = [
  { label: 'Identify this file', detail: 'Read the file name and type, not its contents.', tools: ['read_screen_context'],
    prompt: 'What name and file type are recorded for the asset attached to this request? Use its metadata only; do not infer what is inside the file.' },
]

const review: AssistantAction[] = [
  { label: 'Review the timing', detail: 'Read the saved source for layer start and end times.', tools: ['read_screen_context', 'read_canvas'],
    prompt: 'Read the saved source of this Canvas revision. Summarize the layer start and end times it declares and point out any gaps. If it has no declared timing, say so. Do not edit it.' },
  { label: 'Draft an opening title', detail: 'Suggest a title that fits the text already in this revision.', tools: ['read_screen_context', 'read_canvas'],
    prompt: 'Read the authored text in this Canvas revision and propose a short opening title. If the subject is unclear, ask me about it first. Do not change the Canvas.' },
]

const inspectSelection: AssistantAction = {
  label: 'Inspect the selection', detail: 'Show the selected object and its saved properties.', tools: ['read_screen_context'],
  prompt: 'Read the selection attached to this request. Describe the selected layers or elements and their recorded properties. If no object was included, say so. Do not edit the Canvas.',
}
const polishLayer: AssistantAction = {
  label: 'Adjust selected layer spacing', detail: 'Edit only the selected layer of the current editable revision.',
  tools: ['read_screen_context', 'read_canvas', 'write_on_canvas'],
  prompt: 'Read the selected layer and the saved Canvas source. Adjust only the spacing of this layer for readability, keeping the wording and timing. If the layer is missing, ambiguous or read-only, do not edit. Report whether a new revision was saved.',
}

type Target = Pick<ScreenBinding, 'screen' | 'resourceId' | 'pinnedVersion' | 'readOnly'>

export function getBoundAssistantActions(target: Target, selection: ScreenSelection | null, dismissed = false): readonly AssistantAction[] {
  const { screen, resourceId, pinnedVersion, readOnly } = target
  if (!resourceId) return screen === 'canvases' && !selection ? library : []
  const hint = selection?.hint
  if (!hint || hint.screen_key !== screen || hint.resource.id !== resourceId) return []
  if (screen === 'assets') return hint.resource.kind === 'asset' ? asset : []
  if (hint.resource.kind !== 'canvas' || (pinnedVersion !== undefined && hint.resource.version !== pinnedVersion)) return []
  const objects = dismissed ? [] : hint.selection.filter(ref => ref.kind !== 'asset')
  const editableLayer = pinnedVersion === undefined && readOnly === false && objects.length === 1 &&
    hint.selection.length === 1 && objects[0].kind === 'layer'
  return [...(editableLayer ? [polishLayer] : []), ...(objects.length ? [inspectSelection] : []), ...review]
}