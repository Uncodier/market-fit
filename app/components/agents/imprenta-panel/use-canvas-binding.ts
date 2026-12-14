import { useLayoutEffect, useRef } from 'react'
import type { ImprentaNodeCardProps } from './card-types'
import { CANVAS_NODE, type CanvasTarget, canvasTarget, unbindCanvas } from '@/lib/canvas/node-binding'

export const sameTarget = (a: CanvasTarget | null, b: CanvasTarget | null) =>
  a?.canvas_id === b?.canvas_id && a?.base_version === b?.base_version

/** Serialize our target changes; compare the entire settings document so a graph move or
 * another tab cannot be silently overwritten. No RLS-filtered zero-row success. */
export function useCanvasBinding({ node, actions, supabase }: Pick<ImprentaNodeCardProps,'node'|'actions'|'supabase'>) {
  const alive = useRef(false), latest = useRef(node), queue = useRef(Promise.resolve())
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useLayoutEffect(() => { latest.current = node }, [node])
  const requireLive = () => { if (!alive.current) throw new Error('This card has been closed.') }
  function persist(expected: CanvasTarget | null, target: CanvasTarget | null) {
    requireLive()
    const operation = queue.current.then(async () => {
      requireLive()
      const base = latest.current
      if (base.type !== CANVAS_NODE || !sameTarget(canvasTarget(base.settings?.canvas_target), expected)) throw new Error('The card binding changed. Re-select the Canvas.')
      const settings = unbindCanvas(base.settings)
      if (target) settings.canvas_target = target
      const { data, error } = await supabase.from('instance_nodes').update({ settings })
        .eq('id', base.id).eq('instance_id', base.instance_id).eq('site_id', base.site_id).eq('type', CANVAS_NODE)
        .eq('settings', JSON.stringify(base.settings)).select('id,settings,updated_at').maybeSingle()
      if (error || !data) throw new Error('The Canvas binding was not saved. Review the current card.')
      requireLive()
      const apply = (n: typeof node) => ({ ...n, settings: data.settings, updated_at: data.updated_at })
      latest.current = apply(latest.current)
      actions.setNodes(prev => prev.map(n => n.id === base.id && n.type === CANVAS_NODE &&
        (sameTarget(canvasTarget(n.settings.canvas_target), expected) || sameTarget(canvasTarget(n.settings.canvas_target), target)) ? apply(n) : n))
    })
    queue.current = operation.catch(() => {})
    return actions.trackNodeSave(node.id, operation, 'canvas_target')
  }
  return { persist, requireLive, latest }
}