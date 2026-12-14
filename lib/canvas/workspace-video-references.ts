import { Parser, defaultTreeAdapter, type DefaultTreeAdapterMap, type DefaultTreeAdapterTypes as Tree, type Token } from 'parse5'
import { indexedCanvasBindings } from './binding-manifest'
import { htmlNamespace, htmlVoids, isAssetId, projectionBlocked } from './html5-source'
import { layerKinds, type CanvasDocument } from './model-types'
import { attr, classTokens, sourceIndex, type ElementNode } from './source-index'
import { isWorkspaceVideoDigest } from './source-formats'

export const workspaceVideoMarker = 'data-workspace-video'
type Reference = { layer: string; id: string; digest: string }
const kinds = new Set(layerKinds.map(kind => `cv-${kind}`))
const optionalEnd = new Set('html head body li dt dd p rt rp optgroup option colgroup thead tbody tfoot tr td th'.split(' '))

/** The shared attestation parser only audits token provenance for legacy pins.
 * Compare the already budget-checked tree against its HTML5 tokens for playback
 * too. Never synthesize legacy markers, modify saved HTML, or attest these rows. */
function auditedRootMarkers(doc: CanvasDocument) {
  const starts = new Map<number, string>(), ends = new Map<number, string>(), markers = new Set<number>()
  function invalid(): never { throw Error('Ambiguous workspace video source.') }
  function walk(parent: Tree.ParentNode) {
    const owner = 'tagName' in parent ? parent.sourceCodeLocation : undefined
    let last = owner?.startTag?.endOffset ?? 0
    for (const node of parent.childNodes) {
      if (!('tagName' in node)) continue
      const loc = node.sourceCodeLocation, tag = node.tagName.toLowerCase()
      if (loc?.startTag) {
        if (loc.startOffset < last || loc.endOffset > (owner?.endTag?.startOffset ?? owner?.endOffset ?? Infinity) || starts.has(loc.startOffset)) invalid()
        last = loc.endOffset; starts.set(loc.startOffset, tag)
        if (loc.endTag) ends.set(loc.endTag.startOffset, tag)
        else if (node.namespaceURI === htmlNamespace ? !htmlVoids.has(tag) && !optionalEnd.has(tag) : !doc.source.slice(loc.startOffset,loc.endOffset).endsWith('/>')) invalid()
      } else if (!['html','head','body','tbody','colgroup'].includes(tag)) invalid()
      walk('content' in node ? (node as Tree.Template).content : node)
    }
  }
  walk(sourceIndex(doc).tree)
  class Audit extends Parser<DefaultTreeAdapterMap> {
    override onStartTag(token: Token.TagToken) {
      const at = token.location!.startOffset
      if (starts.get(at) !== token.tagName) invalid()
      starts.delete(at)
      if (token.attrs.some(a => a.name === workspaceVideoMarker)) markers.add(at)
      super.onStartTag(token)
    }
    override onEndTag(token: Token.TagToken) {
      const at = token.location!.startOffset
      if (ends.get(at) !== token.tagName) invalid()
      ends.delete(at); super.onEndTag(token)
    }
  }
  const parser = new Audit({ sourceCodeLocationInfo:true,
    treeAdapter:{...defaultTreeAdapter,detachNode:invalid,insertBefore:invalid,insertTextBefore:invalid,adoptAttributes:invalid},
    onParseError(e) { if (e.code !== 'missing-doctype') invalid() } })
  parser.tokenizer.write(doc.source,true)
  if (starts.size || ends.size) invalid()
  return markers
}

/** Playback candidates, not access grants. Only a unique managed video root
 * can own a reference. A different layer may still own an ordinary revision pin. */
export function workspaceVideoReferences(doc: CanvasDocument): Reference[] {
  if (!doc.managed || !doc.layers.some(layer => Object.hasOwn(layer.attrs,workspaceVideoMarker))) return []
  try {
    const index = sourceIndex(doc)
    if (index.ambiguous || !index.stage) return []
    for (let node: ElementNode | null = index.stage; node;) {
      if (node.namespaceURI !== htmlNamespace || projectionBlocked.has(node.tagName)) return []
      const parent: ElementNode['parentNode'] = node.parentNode
      node = parent && 'tagName' in parent ? parent : null
    }
    const legacy = new Set(indexedCanvasBindings(doc).map(row => row.layer))
    const pending = auditedRootMarkers(doc), rows: Reference[] = []
    for (const layer of doc.layers) {
      const node = index.nodes.get(layer)!, marker = attr(node,workspaceVideoMarker)
      if (marker === undefined) continue
      const id = marker.slice(0,36), digest = marker.slice(37)
      if (!isAssetId(id) || marker[36] !== ':' || !isWorkspaceVideoDigest(digest) || legacy.has(layer.id) ||
          layer.kind !== 'video' || !/^[A-Za-z0-9_-]{1,128}$/.test(layer.id) || !index.bindingAnchors.has(node) ||
          node.namespaceURI !== htmlNamespace || projectionBlocked.has(node.tagName) || htmlVoids.has(node.tagName) ||
          classTokens(node).filter(c => kinds.has(c)).length !== 1 || !pending.delete(node.sourceCodeLocation!.startOffset)) return []
      rows.push({ layer:layer.id, id:id.toLowerCase(), digest })
    }
    return pending.size ? [] : rows
  } catch { return [] }
}