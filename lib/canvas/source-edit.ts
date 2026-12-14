import { declarations } from './declarations'
import { isAssetId } from './html5-source'
import { escapeAttr, escapeText, geometryFields, sourceBytes, validGeometry, validateKeys, type CanvasDocument, type CanvasLayerPatch, type CanvasRange, type CanvasSettings } from './model-types'
import { attr, sourceIndex, type ElementNode } from './source-index'
import { cssDeclaration, safeColor } from './render-style'
import { polygonPoints } from './polygon'
import { canvasPresetShape } from './preset-shape'

export type Replacement = CanvasRange & { value: string }
export type CanvasLayerEdit = CanvasLayerPatch & { polygonSides?: number; shapeFill?: string }
export function replaceRanges(source: string, changes: Replacement[]) {
  const sorted = [...changes].sort((a,b) => b.start - a.start || b.end - a.end)
  let limit = source.length, result = source
  for (const { start, end, value } of sorted) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > limit) throw new Error('Overlapping or stale source ranges.')
    result = result.slice(0,start) + value + result.slice(end); limit = start
  }
  if (result.length > 262144 || sourceBytes(result) > 262144) throw new Error('Canvas source exceeds 256 KiB.')
  return result
}

export function selected(doc: CanvasDocument, id: string, unlock = false) {
  const index = sourceIndex(doc), layers = doc.layers.filter(layer => layer.id === id)
  if (!doc.managed || layers.length !== 1 || !layers[0].editable) throw new Error('This layer is ambiguous or unsupported. Edit it in Source.')
  const layer = layers[0], node = index.nodes.get(layer)
  if (!node?.sourceCodeLocation?.startTag) throw new Error('Stale layer. Re-index the draft.')
  if (layer.locked && !unlock) throw new Error('Unlock the layer before editing.')
  return { node, layer }
}

function slot(doc: CanvasDocument, node: ElementNode, name: string) {
  const loc = node.sourceCodeLocation?.attrs?.[name]
  if (!loc) return null
  const token = doc.source.slice(loc.startOffset,loc.endOffset)
  const m = /^([^\s=]+\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))$/.exec(token)
  if (!m) return { start: loc.startOffset, end: loc.endOffset, raw: null, quoted: false }
  const quoted = m[2] !== undefined || m[3] !== undefined, raw = m[2] ?? m[3] ?? m[4]
  const start = loc.startOffset + m[1].length + (quoted ? 1 : 0)
  return { start, end: start+raw.length, raw, quoted }
}

export function attributes(doc: CanvasDocument, node: ElementNode, values: Record<string,string | null>) {
  const ops: Replacement[] = []; let added = ''
  const loc = node.sourceCodeLocation!
  for (const [key,value] of Object.entries(values)) {
    if (value === (attr(node,key) ?? null)) continue
    const s = slot(doc,node,key), a = loc.attrs?.[key]
    if (value === null) { if (a) ops.push({ start: a.startOffset, end: a.endOffset, value: '' }); continue }
    if (!s) added += ` ${key}="${escapeAttr(value)}"`
    else if (s.raw === null) ops.push({start:s.start,end:s.end,value:`${key}="${escapeAttr(value)}"`})
    else ops.push({start:s.start,end:s.end,value:s.quoted ? escapeAttr(value) : `"${escapeAttr(value)}"`})
  }
  if (added) {
    const end = loc.startTag!.endOffset, start = end - (doc.source.slice(end-2,end) === '/>' ? 2 : 1)
    ops.push({ start, end: start, value: added })
  }
  return ops
}

// Only host inspector fields; richer CSS is preserved and can be authored in Source.
const styleProps = new Set(['background','background-color','color','font-size','font-weight','font-family','text-align','object-position','--shadow-color','--shadow-blur','--blur','border-radius','line-height','letter-spacing','fill'])
function updateStyle(doc: CanvasDocument, node: ElementNode, props: Record<string,string>) {
  const prev = attr(node,'style') || '', parsed = declarations(prev), s = slot(doc,node,'style')
  if (!parsed.editable) throw new Error('Complex inline CSS. Edit this style in Source.')
  if (s && s.raw !== prev) throw new Error('Encoded inline CSS. Edit this style in Source.')
  const valueEdits: Replacement[] = []; let added = ''
  for (const [key,value] of Object.entries(props)) {
    if (value === parsed.style[key]) continue
    const r = parsed.spans.get(key)
    if (r) valueEdits.push({ ...r,value })
    else added += `${key}:${value};`
  }
  if (!valueEdits.length && !added) return []
  if (added) valueEdits.push({ start:prev.length,end:prev.length,value: (prev.trim() && !prev.trimEnd().endsWith(';') ? ';' : '') + added })
  if (!s?.quoted) return attributes(doc,node,{ style: replaceRanges(prev,valueEdits) })
  return valueEdits.map(r => ({ start:s.start+r.start,end:s.start+r.end,value:escapeAttr(r.value) }))
}

export { isAssetId } from './html5-source'
export function editCanvasSettings(doc: CanvasDocument, patch: Partial<CanvasSettings>) {
  if (!doc.managed) throw new Error('This Canvas has no editable stage. Use Source.')
  const stage = sourceIndex(doc).stage
  if (!stage?.sourceCodeLocation?.startTag) throw new Error('The stage is unavailable. Reopen Canvas settings.')
  const values: Record<string,string> = {}
  for (const [field,name,min,max] of [
    ['width','data-width',1,16384], ['height','data-height',1,16384],
    ['masterVolume','data-master-volume',0,100], ['audioFadeInMs','data-audio-fade-in-ms',0,doc.durationMs],
    ['audioFadeOutMs','data-audio-fade-out-ms',0,doc.durationMs],
  ] as const) {
    const n = patch[field]
    if (n === undefined) continue
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Canvas setting must be a whole number between ${min} and ${max}.`)
    if (n !== doc[field]) values[name] = String(n)
  }
  return replaceRanges(doc.source,attributes(doc,stage,values))
}

export function editCanvasLayer(doc: CanvasDocument, id: string, patch: CanvasLayerEdit) {
  const { layer, node } = selected(doc,id,patch.locked === false && Object.keys(patch).length === 1)
  const values: Record<string,string|null> = {}, props: Record<string,string> = {}, ops: Replacement[] = []
  if (patch.style) for (const [key,value] of Object.entries(patch.style)) {
    if (typeof value !== 'string' || !styleProps.has(key) || !(key==='--shadow-color' ? safeColor(value) : key==='--blur' || key==='--shadow-blur' ? /^\d{1,2}(?:\.\d{1,2})?px$/.test(value) : cssDeclaration(key,value))) {
      throw new Error('Unsupported inspector style. Use Source for custom CSS.')
    }
    props[key] = value
  }
  for (const field of geometryFields) {
    const n = patch[field]
    if (n === undefined || n === layer[field]) continue
    if (!validGeometry(field,n)) throw new Error(`Invalid ${field}.`)
    props[`--${field}`] = `${n}${field === 'rotate' ? 'deg' : field === 'opacity' ? '' : 'px'}`
  }
  if (patch.name !== undefined && patch.name !== layer.name) {
    if (!patch.name.trim() || patch.name.length > 200) throw new Error('Use a layer name between 1 and 200 characters.')
    values['data-name'] = patch.name
  }
  if (patch.text !== undefined && patch.text !== layer.text) {
    if (!layer.textRange) throw new Error('Rich text has no unambiguous text span. Use Source.')
    ops.push({ ...layer.textRange, value: escapeText(patch.text) })
  }
  if (patch.polygonSides !== undefined || patch.shapeFill !== undefined) {
    const shape = canvasPresetShape(doc, layer), shapeAttrs: Record<string, string> = {}
    if (patch.polygonSides !== undefined) {
      if (shape?.type !== 'polygon') throw new Error('This SVG is not an editable polygon. Use Source.')
      shapeAttrs.points = polygonPoints(patch.polygonSides)
    }
    if (patch.shapeFill !== undefined) {
      if (!shape || !cssDeclaration('fill', patch.shapeFill)) throw new Error('Unsupported shape fill. Use Source for custom SVG.')
      shapeAttrs.fill = patch.shapeFill
    }
    if (shape) ops.push(...attributes(doc, shape.node, shapeAttrs))
  }
  for (const key of ['locked','hidden'] as const) if (patch[key] !== undefined && patch[key] !== layer[key]) values[`data-${key}`] = String(patch[key])
  for (const edge of ['enter','exit'] as const) {
    if (patch[edge] !== undefined) {
      if (!['none','fade','slide-up','zoom'].includes(patch[edge])) throw new Error('Unsupported transition.')
      values[`data-${edge}`] = patch[edge]
    }
    const ms = patch[`${edge}Ms`]
    if (ms !== undefined) { if (!Number.isInteger(ms) || ms < 0 || ms > 7200000) throw new Error('Invalid transition duration.'); values[`data-${edge}-ms`] = String(ms) }
    if (patch[edge] !== undefined || ms !== undefined) values[`data-${edge}-offset-ms`] = null
  }
  if (patch.fit !== undefined) { if (!['cover','contain'].includes(patch.fit)) throw new Error('Invalid fit.'); values['data-fit'] = patch.fit }
  if (patch.effect !== undefined) { if (!['none','blur','shadow'].includes(patch.effect)) throw new Error('Invalid effect.'); values['data-effect'] = patch.effect }
  if (patch.fontAssetId !== undefined) { if (patch.fontAssetId !== null && !isAssetId(patch.fontAssetId)) throw new Error('Invalid font asset.'); values['data-font-asset-id'] = patch.fontAssetId }
  const a = patch.inMs ?? layer.inMs, b = patch.outMs ?? layer.outMs
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b > doc.durationMs || b <= a) throw new Error('Keep the clip within the composition and at least 1 ms long.')
  if (a !== layer.inMs) values['data-in'] = String(a)
  if (b !== layer.outMs) values['data-out'] = String(b)
  const trim = b-a !== layer.outMs-layer.inMs, delta = trim ? a-layer.inMs : 0
  let keys = patch.keys
  if (!keys && trim && layer.keys.length) {
    const adjusted = layer.keys.map(k => ({ ...k,t:k.t-delta })); keys = adjusted.filter(k => k.t >= 0 && k.t < b-a)
    if (keys.length !== adjusted.length && !patch.discardKeys) throw new Error('This trim discards keyframes. Confirm before trimming.')
  }
  if (keys && JSON.stringify(keys) !== JSON.stringify(layer.keys)) {
    if (!validateKeys(keys,b-a)) throw new Error('Invalid or conflicting keyframes.')
    values['data-keys'] = JSON.stringify(keys)
  } else if (keys && !validateKeys(keys,b-a)) throw new Error('Keys outside the trimmed clip.')
  const offset = patch.mediaOffsetMs ?? ((layer.kind === 'audio' || layer.kind === 'video') ? layer.mediaOffsetMs+delta : layer.mediaOffsetMs)
  if (offset !== layer.mediaOffsetMs) {
    if (!Number.isInteger(offset) || offset < 0 || offset > 86400000) throw new Error('Trim cannot extend before the start of the media.')
    values['data-media-offset-ms'] = String(offset)
  }
  if (Object.keys(props).length) ops.push(...updateStyle(doc,node,props))
  return replaceRanges(doc.source,[...ops,...attributes(doc,node,values)])
}