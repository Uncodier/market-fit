import { createCanvasStarter, editCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { planPoseEdit } from '@/lib/canvas/pose-edit'
import { sampleCanvasGeometry } from '@/lib/canvas/runtime'

const starter = parseCanvasDocument(createCanvasStarter({title:'Pose edit'}))
const doc = parseCanvasDocument(editCanvasLayer(starter,'headline',{inMs:500,outMs:4000,x:20,
  keys:[{t:0,x:40},{t:2000,x:200,y:110,ease:'ease-in-out',easeRange:[.13,.81]},{t:2500,x:240}]}))
const layer = doc.layers[1]
const apply = (patch: Parameters<typeof editCanvasLayer>[2])=>parseCanvasDocument(editCanvasLayer(doc,layer.id,patch)).layers[1]

test('a new key has no effect before its time, including a pre-existing partial eased interval',()=>{
  const time=1500, next=planPoseEdit(layer,time,{x:410})
  if (next.kind!=='choose') throw new Error('Expected a confirmation')
  const changed=apply(next.keyframe)
  for (let t=layer.inMs;t<time;t++) {
    const before=sampleCanvasGeometry(layer,t), after=sampleCanvasGeometry(changed,t)
    expect(after.x).toBeCloseTo(before.x,3)
    expect(after.y).toBe(before.y)
  }
  expect(sampleCanvasGeometry(changed,time).x).toBe(410)
  expect(sampleCanvasGeometry(changed,2500)).toEqual(sampleCanvasGeometry(layer,2500))
  expect(changed.keys.find(key=>key.t===2000)).toEqual(layer.keys[1])
  expect(layer.keys).toHaveLength(3)
})

test('whole-clip replacement preserves shared keys and other properties, including their easing',()=>{
  const next=planPoseEdit(layer,1600,{x:330})
  if (next.kind!=='choose') throw new Error('Expected a confirmation')
  const changed=apply(next.wholeClip)
  expect(changed.keys).toEqual([{t:2000,y:110,ease:'ease-in-out',easeRange:[.13,.81]}])
  for (const t of [500,1600,2500,3900]) {
    expect(sampleCanvasGeometry(changed,t)).toEqual({...sampleCanvasGeometry(layer,t),x:330})
  }
})

test('the start and an existing key update directly, and an edit at the first subsequent tick preserves the start',()=>{
  expect(planPoseEdit(layer,500,{x:80}).kind).toBe('direct')
  expect(planPoseEdit(layer,2500,{x:80,y:20}).kind).toBe('direct')
  expect(planPoseEdit(layer,1500,{x:sampleCanvasGeometry(layer,1500).x})).toEqual({kind:'direct',patch:{}})
  expect(()=>planPoseEdit(layer,1500,{opacity:2})).toThrow('Invalid opacity')
  const next=planPoseEdit(layer,501,{x:80})
  if (next.kind!=='choose') throw new Error('Expected a confirmation')
  const changed=apply(next.keyframe)
  expect(sampleCanvasGeometry(changed,500).x).toBe(40)
  expect(sampleCanvasGeometry(changed,501).x).toBe(80)
})