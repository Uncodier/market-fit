import { attributes, isAssetId, replaceRanges, selected } from './source-edit'
import { descendants, parseCanvasDocument, sourceIndex } from './source-index'
import { isWorkspaceMediaDigest, type CanvasBinAsset } from './source-formats'
import { escapeAttr, escapeText, isObjectId, layerKinds, validGeometry, type CanvasDocument, type CanvasRange, type NewCanvasLayer } from './model-types'

function newId(doc: CanvasDocument, id: string) {
  if (!isObjectId(id) || doc.layers.some(l => l.id === id)) throw new Error('Use a fresh, unique layer ID.')
}
export function deleteCanvasLayer(doc: CanvasDocument, id: string) {
  const { layer } = selected(doc,id)
  return replaceRanges(doc.source,[{ ...layer.range,value:'' }])
}
export function duplicateCanvasLayer(doc: CanvasDocument, id: string, freshId: string) {
  newId(doc,freshId)
  const { node, layer } = selected(doc,id), {start,end} = layer.range
  // DOM IDs may be referenced anywhere (including CSS, script or SVG). Do not guess a remapping.
  if ([node,...descendants(node)].some(el => el.attrs.some(a => a.name === 'id'))) throw new Error('This subtree contains referenced DOM IDs. Duplicate it explicitly in Source.')
  const copy = replaceRanges(doc.source.slice(start,end),attributes(doc,node,{'data-layer-id':freshId,'data-name':`${layer.name} copy`}).map(op => ({ ...op,start:op.start-start,end:op.end-start })))
  return replaceRanges(doc.source,[{ start:end,end,value:copy }])
}
export function reorderCanvasLayer(doc: CanvasDocument, id: string, direction: 'forward' | 'backward') {
  const { layer } = selected(doc,id), next = doc.layers[doc.layers.indexOf(layer)+(direction === 'forward' ? 1 : -1)]
  if (!next) return doc.source
  return reorderCanvasLayerRelative(doc,id,next.id,direction === 'forward' ? 'before' : 'after')
}

/** Position is in front-to-back display order; the source paints back to front. */
export function reorderCanvasLayerRelative(doc: CanvasDocument, id: string, targetId: string, position: 'before' | 'after'): string {
  if (position !== 'before' && position !== 'after') throw new Error('Invalid relative layer position.')
  const { layer } = selected(doc,id), { layer: target } = selected(doc,targetId)
  if (layer === target) return doc.source
  const from = doc.layers.indexOf(layer), anchor = doc.layers.indexOf(target)
  const to = anchor - (from < anchor ? 1 : 0) + (position === 'before' ? 1 : 0)
  if (from === to) return doc.source

  // Rotate only managed sibling slots, leaving comments, whitespace and unmanaged siblings in place.
  const first = Math.min(from,to), last = Math.max(from,to)
  const slots = doc.layers.slice(first,last+1)
  if (slots.some(l => !l.editable || l.locked)) throw new Error('A layer in the move is locked or ambiguous.')
  const ordered = from < to ? [...slots.slice(1),layer] : [layer,...slots.slice(0,-1)]
  const markup = (r: CanvasRange) => doc.source.slice(r.start,r.end)
  const value = ordered.map((l,i) => (i ? doc.source.slice(slots[i-1].range.end,slots[i].range.start) : '') + markup(l.range)).join('')
  const source = replaceRanges(doc.source,[{ start:slots[0].range.start,end:slots[slots.length-1].range.end,value }])

  // An implicit HTML end tag can depend on which sibling follows it.
  const next = parseCanvasDocument(source)
  if (!next.managed || next.layers.length !== doc.layers.length || ordered.some((l,i) => {
    const n = next.layers[first+i]
    return !n.editable || n.id !== l.id || source.slice(n.range.start,n.range.end) !== markup(l.range)
  })) throw new Error('This reorder would create ambiguous HTML. Review it in Source.')
  return source
}

function stage(doc: CanvasDocument, content: string) {
  return `<main class="cv-stage" data-cv-runtime="1" data-width="${doc.width}" data-height="${doc.height}" data-duration-ms="${doc.durationMs}" data-fps="${doc.fps}">${content}</main>`
}
function validateInsertion(doc: CanvasDocument, source: string, id: string, expectedMarkup: string) {
  const next = parseCanvasDocument(source), layer = next.layers.find(l => l.id === id)
  if (!next.managed || !layer?.editable || next.layers.length !== doc.layers.length+1 || source.slice(layer.range.start,layer.range.end) !== expectedMarkup) {
    throw new Error('This insertion would create ambiguous HTML. Review it in Source.')
  }
  return source
}
export type CanvasLayerInsertion = NewCanvasLayer & { width?: number; height?: number } & Pick<CanvasBinAsset, 'workspaceImageDigest' | 'workspaceVideoDigest'>

function assetAttribute({kind,assetId,workspaceImageDigest,workspaceVideoDigest}: CanvasLayerInsertion) {
  if (workspaceVideoDigest !== undefined && (kind !== 'video' || !assetId || !isWorkspaceMediaDigest(workspaceVideoDigest))) throw new Error('Invalid workspace video reference.')
  if (workspaceImageDigest !== undefined && (kind !== 'image' || !assetId || !isWorkspaceMediaDigest(workspaceImageDigest))) throw new Error('Invalid workspace image reference.')
  const digest = workspaceImageDigest ?? workspaceVideoDigest
  if (digest && assetId) return ` data-workspace-${kind}="${assetId.toLowerCase()}:${digest}"`
  return assetId ? ` data-asset-id="${escapeAttr(assetId)}"` : ''
}

export function insertCanvasLayer(doc: CanvasDocument, input: CanvasLayerInsertion) {
  newId(doc,input.id)
  const index = sourceIndex(doc)
  if (index.stages && !doc.managed) throw new Error('Unsupported stage. Edit the existing source explicitly.')
  const { kind, id, x = 24, y = 24, inMs = 0, name = kind[0].toUpperCase()+kind.slice(1), width = 360, height = 120 } = input
  if (!layerKinds.includes(kind) || !validGeometry('x',x) || !validGeometry('y',y) || !Number.isInteger(inMs) || inMs < 0 || inMs >= doc.durationMs) throw new Error('Invalid layer placement.')
  if (!validGeometry('w',width) || !validGeometry('h',height)) throw new Error('Invalid layer size.')
  if (input.assetId && !isAssetId(input.assetId)) throw new Error('Invalid asset reference.')
  const { outMs } = input
  if (outMs !== undefined && (!Number.isInteger(outMs) || outMs <= inMs || outMs > doc.durationMs)) throw new Error('Invalid clip end.')
  const clipEnd = outMs === undefined ? '' : ` data-out="${outMs}"`
  const asset = assetAttribute(input)
  const style = `--x:${x}px;--y:${y}px;--w:${Math.min(width,doc.width)}px;--h:${Math.min(height,doc.height)}px` + (kind === 'text' ? ';font-size:32px;color:#222222' : kind === 'box' ? ';background:#537d75' : '')
  const props = `class="cv-layer cv-${kind}" data-layer-id="${escapeAttr(id)}" data-name="${escapeAttr(name)}" data-in="${inMs}"${clipEnd}${asset} style="${style}"`
  const inner = kind === 'text' || kind === 'file' ? escapeText(input.text ?? (kind === 'text' ? 'Title' : name))
    : kind === 'svg' || kind === 'html' ? input.html ?? (kind === 'svg' && !asset ? '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#537d75"/></svg>' : '') : ''
  const markup = `<div ${props}>${inner}</div>`
  const root = index.tree.childNodes.find(n => 'tagName' in n && n.tagName === 'html')
  const start = index.stage?.sourceCodeLocation?.endTag?.startOffset ?? index.body?.sourceCodeLocation?.endTag?.startOffset ?? (root && 'tagName' in root ? root.sourceCodeLocation?.endTag?.startOffset : undefined) ?? doc.source.length
  return validateInsertion(doc, replaceRanges(doc.source,[{ start,end:start,value: index.stage ? markup : stage(doc, markup) }]),id,markup)
}

/** Explicit opt-in only: wrap a whole, indexed sibling. Never wrap a guessed text selection. */
export function wrapCanvasSelection(doc: CanvasDocument, range: CanvasRange, id: string) {
  newId(doc,id)
  const index = sourceIndex(doc), parent = index.stage ?? index.body
  if (!parent || index.stages && !index.stage) throw new Error('No unambiguous parent for this selection.')
  if (!parent.childNodes.some(el => 'tagName' in el && el.sourceCodeLocation?.startOffset === range.start && el.sourceCodeLocation.endOffset === range.end && !!el.sourceCodeLocation.endTag) || doc.layers.some(l => l.range.start === range.start)) {
    throw new Error('Select a complete, unmanaged element directly inside the stage or body.')
  }
  const wrapped = `<div class="cv-layer cv-html" data-layer-id="${escapeAttr(id)}" data-name="HTML" style="--x:0px;--y:0px;--w:${doc.width}px;--h:${doc.height}px">${doc.source.slice(range.start,range.end)}</div>`
  return validateInsertion(doc,replaceRanges(doc.source,[{ ...range,value:index.stage ? wrapped : stage(doc,wrapped) }]),id,wrapped)
}