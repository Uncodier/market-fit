import { geometryFields, isObjectId, type CanvasDocument, type CanvasKey, type CanvasLayer } from './model-types'
import { afterTime, keyTracks } from './playhead-budget'
import { addKey, copyCurve } from './keyframe-curves'
import { sampleCanvasGeometry, transitionWindow } from './runtime'
import { attributes, replaceRanges, selected } from './source-edit'
import { descendants, parseCanvasDocument, sourceIndex, type ElementNode } from './source-index'

function freshId(doc: CanvasDocument, id: string) {
  if (!isObjectId(id) || doc.layers.some(l => l.id === id)) throw new Error('Use a fresh, unique layer ID.')
}

function assertCloneable(node: ElementNode) {
  // DOM IDs can be referenced by CSS and SVG. Keep the same conservative rule as Duplicate.
  if ([node,...descendants(node)].some(el => el.attrs.some(a => a.name === 'id'))) {
    throw new Error('This clip contains DOM IDs. Copy or split it explicitly in Source.')
  }
}

function markup(doc: CanvasDocument, layer: CanvasLayer, node: ElementNode, changes: Record<string,string|null>) {
  const {start,end} = layer.range
  return replaceRanges(doc.source.slice(start,end),attributes(doc,node,changes).map(op => ({ ...op,start:op.start-start,end:op.end-start })))
}

function checkInsertion(doc: CanvasDocument, source: string, id: string, expected: string, leftId?: string) {
  const next = parseCanvasDocument(source), added = next.layers.find(l => l.id === id)
  if (!next.managed || !added?.editable || next.layers.length !== doc.layers.length+1 ||
    source.slice(added.range.start,added.range.end) !== expected || (leftId && !next.layers.some(l => l.id === leftId && l.editable))) {
    throw new Error('This edit exceeds clip limits or creates ambiguous HTML. Review it in Source.')
  }
  return source
}

function splitKeys(layer: CanvasLayer, cut: number) {
  const left: CanvasKey[] = [], right: CanvasKey[] = [], tracks = keyTracks(layer)
  const atCut = sampleCanvasGeometry(layer,layer.inMs+cut)
  const beforeCut = sampleCanvasGeometry(layer,layer.inMs+cut-1)
  for (const field of geometryFields) {
    const keys = tracks[field], i = afterTime(keys,cut-1), before = keys[i-1], after = keys[i]
    for (const key of keys.slice(0,i)) addKey(left,field,key[field]!,key.t,key)
    if (!keys.length) continue
    const start = before?.t ?? 0
    if (after && cut-1 > start) addKey(left,field,beforeCut[field],cut-1,copyCurve(after,0,(cut-1-start)/(after.t-start)))
    addKey(right,field,atCut[field],0)
    for (const key of keys.slice(i)) {
      if (key.t === cut) continue
      const timing = key === after ? copyCurve(key,(cut-start)/(key.t-start),1) : key
      addKey(right,field,key[field]!,key.t-cut,timing)
    }
  }
  return [left.sort((a,b)=>a.t-b.t),right.sort((a,b)=>a.t-b.t)]
}

function transition(layer: CanvasLayer, edge: 'enter'|'exit', removed: number): Record<string,string> {
  const window = transitionWindow(layer,edge)
  if (!window || !layer.attrs[`data-${edge}`] || layer.attrs[`data-${edge}`] === 'none') return {}
  return {
    [`data-${edge}-ms`]:String(window),
    [`data-${edge}-offset-ms`]:String(Math.min(window,Number(layer.attrs[`data-${edge}-offset-ms`] || 0)+removed)),
  }
}

/** One source edit creates two adjacent, independently movable clips. */
export function splitCanvasClip(doc: CanvasDocument, id: string, time: number, newId: string) {
  freshId(doc,newId)
  const {layer,node} = selected(doc,id)
  if (!Number.isInteger(time) || time <= layer.inMs || time >= layer.outMs) throw new Error('Move the playhead inside the clip to split it.')
  assertCloneable(node)
  const cut = time-layer.inMs, [leftKeys,rightKeys] = splitKeys(layer,cut)
  const left = markup(doc,layer,node,{'data-out':String(time),'data-keys':leftKeys.length ? JSON.stringify(leftKeys) : null,
    ...transition(layer,'enter',0),...transition(layer,'exit',layer.outMs-time)})
  const mediaOffset: Record<string,string> = layer.kind === 'video' || layer.kind === 'audio' ? {'data-media-offset-ms':String(layer.mediaOffsetMs+cut)} : {}
  const right = markup(doc,layer,node,{'data-layer-id':newId,'data-name':`${layer.name.slice(0,193)} (split)`,
    'data-in':String(time),'data-out':String(layer.outMs),'data-keys':rightKeys.length ? JSON.stringify(rightKeys) : null,
    ...mediaOffset,...transition(layer,'enter',cut),...transition(layer,'exit',0)})
  return checkInsertion(doc,replaceRanges(doc.source,[{...layer.range,value:left+'\n'+right}]),newId,right,id)
}

export type CanvasClip = { readonly markup: string; readonly durationMs: number }

export function copyCanvasClip(doc: CanvasDocument, id: string): CanvasClip {
  const {layer,node} = selected(doc,id,true)
  assertCloneable(node)
  const durationMs = layer.outMs-layer.inMs
  return {durationMs,markup:markup(doc,layer,node,{'data-in':'0','data-out':String(durationMs),'data-locked':null})}
}

export function pasteCanvasClip(doc: CanvasDocument, clip: CanvasClip, time: number, id: string) {
  freshId(doc,id)
  if (!doc.managed) throw new Error('Paste into a Canvas with a managed timeline.')
  if (!Number.isInteger(time) || time < 0 || time + clip.durationMs > doc.durationMs) throw new Error('The clip does not fit here. Move the playhead earlier.')
  const wrapped = `<main class="cv-stage" data-cv-runtime="1" data-width="1" data-height="1" data-duration-ms="${clip.durationMs}">${clip.markup}</main>`
  const fragment = parseCanvasDocument(wrapped), [layer] = fragment.layers
  if (!fragment.managed || fragment.layers.length !== 1 || !layer?.editable || layer.inMs !== 0 || layer.outMs !== clip.durationMs ||
    wrapped.slice(layer.range.start,layer.range.end) !== clip.markup) throw new Error('The copied clip is invalid.')
  const {node} = selected(fragment,layer.id,true)
  assertCloneable(node)
  const pasted = markup(fragment,layer,node,{'data-layer-id':id,'data-in':String(time),'data-out':String(time+clip.durationMs)})
  const start = sourceIndex(doc).stage!.sourceCodeLocation!.endTag!.startOffset
  return checkInsertion(doc,replaceRanges(doc.source,[{start,end:start,value:'\n'+pasted+'\n'}]),id,pasted)
}