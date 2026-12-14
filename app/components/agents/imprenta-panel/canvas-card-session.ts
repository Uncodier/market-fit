import type { InstanceNode } from '@/app/types/instance-nodes'
import type { CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import { canvasTarget, CANVAS_NODE, type CanvasTarget } from '@/lib/canvas/node-binding'
import type { ScreenContextHint } from '@/lib/canvas/screen-context'

export function boundSelection(selection: CanvasEditorSelection, target: CanvasTarget) {
  const { resource, screen_key } = selection.hint
  if (screen_key !== 'contentCreator' || resource.kind !== 'canvas' || resource.id !== target.canvas_id || resource.version !== target.base_version) {
    throw new Error('The selection no longer matches this card. Select the object again.')
  }
  return selection
}

/** One graph mount and actor/site/instance only. A prompt chip is not node settings. */
export class CanvasCardSession {
  readonly chips = new Map<string, CanvasEditorSelection>()
  private guard?: { node: string; leave: (proceed: () => void) => void }
  constructor(readonly actor: string | undefined, readonly site: string | null | undefined, readonly instance?: string) {}
  accepts(node: InstanceNode) { return !!this.actor && this.site === node.site_id && this.instance === node.instance_id && node.type === CANVAS_NODE }
  prune(ids: Set<string>) {
    for (const id of this.chips.keys()) if (!ids.has(id)) this.chips.delete(id)
  }
  register(node: string, leave: (proceed: () => void) => void) {
    const guard = { node, leave }; this.guard = guard
    return () => { if (this.guard === guard) this.guard = undefined }
  }
  beforeSwitch(next: string | null, proceed: () => void) {
    if (this.guard && this.guard.node !== next) this.guard.leave(proceed)
    else proceed()
  }
  captureClosed(node: InstanceNode): ScreenContextHint {
    const target = canvasTarget(node.settings?.canvas_target)
    if (!this.accepts(node) || !target) throw new Error('Choose a Canvas first.')
    const chip = this.chips.get(node.id)
    return chip ? boundSelection(chip, target).hint : { schema_version: 1, screen_key: 'contentCreator',
      resource: { kind: 'canvas', id: target.canvas_id, version: target.base_version }, selection: [], view: { mode: 'design' } }
  }
}