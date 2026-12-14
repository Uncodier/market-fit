import { createCanvasStarter, editCanvasLayer, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { filmstripCamera, filmstripSamples, filmstripTileCount } from '@/lib/canvas/filmstrip'

const base = parseCanvasDocument(createCanvasStarter({title:'Filmstrip'}))

test('samples in clip order, prefers key poses in interior slots, and clamps the tile budget',()=>{
  const doc = parseCanvasDocument(editCanvasLayer(base,'headline',{
    inMs:500,outMs:4500,keys:[{t:1800,x:400,w:300,rotate:90,opacity:.4}],enter:'fade',enterMs:400,
  }))
  const layer = doc.layers[1], samples = filmstripSamples(layer,5)
  expect(samples.map(({time})=>time)).toEqual([500,1699,2300,3299,4499])
  expect(samples[0].pose.opacity).toBe(0)
  expect(samples[2].pose).toMatchObject({x:400,w:300,rotate:90,opacity:.4})
  expect(filmstripCamera(samples).w).toBeGreaterThan(samples[2].pose.w)
  expect(filmstripTileCount(75)).toBe(1)
  expect(filmstripTileCount(450)).toBe(5)
  expect(filmstripTileCount(100_000)).toBe(16)
  expect(filmstripSamples(layer,1)[0].pose.opacity).toBeGreaterThan(0)
  expect(filmstripSamples({...layer,outMs:layer.inMs+1},16).map(({time})=>time)).toEqual([layer.inMs])
})

test('moving a clip keeps the same source frames; an in-point trim drops the earlier source samples',()=>{
  const source = insertCanvasLayer(base,{id:'video',kind:'video',inMs:500,outMs:3500})
  const video = parseCanvasDocument(source)
  const samples = (doc: typeof video) => filmstripSamples(doc.layers.at(-1)!,3).map(({pose})=>pose.mediaSeconds)
  expect(samples(video)).toEqual([0,1.499,2.999])
  expect(samples(parseCanvasDocument(editCanvasLayer(video,'video',{inMs:800,outMs:3800})))).toEqual(samples(video))
  expect(samples(parseCanvasDocument(editCanvasLayer(video,'video',{inMs:1500})))).toEqual([1,1.999,2.999])
})