import type { CanvasKey, GeometryField } from './model-types'

/** Keep an interval's original easing when only part of it remains. */
export function copyCurve(key: CanvasKey, from: number, to: number): Pick<CanvasKey,'ease'|'easeRange'> {
  if (!key.ease || key.ease === 'linear') return {ease:key.ease}
  const [a,b] = key.easeRange ?? [0,1]
  return {ease:key.ease,easeRange:[a+(b-a)*from,a+(b-a)*to]}
}

/** Never merge properties that have different incoming curves. */
export function addKey(keys: CanvasKey[], field: GeometryField, value: number, t: number, {ease,easeRange}: Pick<CanvasKey,'ease'|'easeRange'> = {}) {
  const index = keys.findIndex(k => k.t === t && k.ease === ease && k[field] === undefined &&
    k.easeRange?.[0] === easeRange?.[0] && k.easeRange?.[1] === easeRange?.[1])
  if (index >= 0) keys[index] = {...keys[index],[field]:value}
  else keys.push({t,[field]:value,ease,easeRange})
}