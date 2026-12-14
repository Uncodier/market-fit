import { geometryFields, validGeometry, type CanvasGeometry, type CanvasKey, type CanvasLayer, type CanvasLayerPatch } from './model-types'
import { sampleCanvasGeometry } from './runtime'
import { afterTime, keyTracks } from './playhead-budget'
import { addKey, copyCurve } from './keyframe-curves'

/** Edit only changed tracks at this playhead. The base is the implicit key at clip-local zero. */
export function posePatchAtTime(layer: CanvasLayer, time: number, changes: Partial<CanvasGeometry>): CanvasLayerPatch {
  const t = time-layer.inMs
  if (!Number.isInteger(t) || t < 0 || time >= layer.outMs) throw new Error('Move the playhead inside this clip first.')
  const previous = sampleCanvasGeometry(layer,time), patch: CanvasLayerPatch = {}
  let keys: CanvasKey[] | undefined
  for (const field of geometryFields) {
    const value = changes[field]
    if (value === undefined || value === previous[field]) continue
    // A timestamp can have multiple keys with distinct properties and easing.
    const entries = keys ?? layer.keys
    let slot = entries.findIndex(k => k.t === t && k[field] !== undefined)
    if (slot < 0 && t === 0) { patch[field] = value; continue }
    if (slot < 0) slot = entries.findIndex(k => k.t === t)
    keys ??= [...layer.keys]
    if (slot < 0) keys.push({t,[field]:value})
    else keys[slot] = {...keys[slot],[field]:value}
  }
  if (keys) patch.keys = keys
  return patch
}

export type PoseEditPlan = { kind:'direct'; patch:CanvasLayerPatch } | {
  kind:'choose'; keyframe:CanvasLayerPatch; wholeClip:CanvasLayerPatch
}

export function planPoseEdit(layer: CanvasLayer, time: number, changes: Partial<CanvasGeometry>): PoseEditPlan {
  const old = sampleCanvasGeometry(layer,time), t = time-layer.inMs
  const fields = geometryFields.filter(field=>changes[field] !== undefined && changes[field] !== old[field])
  if (!fields.length) return {kind:'direct',patch:{}}
  for (const field of fields) if (!validGeometry(field,changes[field]!)) throw new Error(`Invalid ${field}.`)
  const patch = posePatchAtTime(layer,time,changes)
  const tracks = keyTracks(layer)
  if (t === 0 || fields.every(field=>tracks[field].some(key=>key.t === t))) return {kind:'direct',patch}

  const keys = [...patch.keys!]
  const before = sampleCanvasGeometry(layer,time-1)
  for (const field of fields) {
    // Preserve the entire prefix, including easing. One millisecond is the
    // smallest Canvas tick; the new value first takes effect at the playhead.
    const track = tracks[field], i = afterTime(track,t-1)
    const start = track[i-1]?.t ?? 0, end = track[i]
    if (t-1 > start) addKey(keys,field,before[field],t-1,end ? copyCurve(end,0,(t-1-start)/(end.t-start)) : undefined)
  }
  const wholeClip: CanvasLayerPatch = {}
  for (const field of fields) wholeClip[field] = changes[field]!
  const remaining = layer.keys.flatMap(key=>{
    if (!fields.some(field=>key[field] !== undefined)) return [key]
    const keep = {...key}
    for (const field of fields) delete keep[field]
    return geometryFields.some(field=>keep[field] !== undefined) ? [keep] : []
  })
  if (remaining.length !== layer.keys.length || remaining.some((key,i)=>key !== layer.keys[i])) wholeClip.keys = remaining
  return {kind:'choose',keyframe:{keys:keys.sort((a,b)=>a.t-b.t)},wholeClip}
}