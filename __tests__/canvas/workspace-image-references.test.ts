/** @jest-environment node */
import { deriveCanvasBindings } from '@/lib/canvas/binding-manifest'
import { createCanvasStarter, duplicateCanvasLayer, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { frameAssetPlans, loadFrameAssetPlans, loadFrameAssets } from '@/lib/canvas/frame-assets'
import { projection } from '@/lib/canvas/projection'
import { maxCanvasImageBytes } from '@/lib/canvas/source-formats'
import { workspaceMediaReferences } from '@/lib/canvas/workspace-media-references'
import { workspaceVideoReferences } from '@/lib/canvas/workspace-video-references'

const id = 'abcdefab-0000-4000-8000-000000000007', digest = '1f'.repeat(32)
const imageMarker = `data-workspace-image="${id}:${digest}"`, videoMarker = imageMarker.replace('image','video'), pin = `data-asset-id="${id}"`
const scope = {siteId:id,actorId:id,canvasId:id,version:7}
const img = (attrs=imageMarker,inner='') => `<div class="cv-layer cv-image" data-layer-id="photo" ${attrs}>${inner}</div>`
const video = `<div class="cv-layer cv-video" data-layer-id="clip" ${videoMarker}></div>`
const stage = (content:string) => `<main class="cv-stage" data-cv-runtime="1" data-width="640" data-height="360" data-duration-ms="5000">${content}</main>`

it('stores one durable playback identity on each new image root; neither duplication nor rendering turns it into a pin',()=>{
  const starter = parseCanvasDocument(createCanvasStarter({title:'Photos'}))
  const source = insertCanvasLayer(starter,{kind:'image',id:'photo',assetId:id.toUpperCase(),workspaceImageDigest:digest,width:64,height:96})
  expect(source).toContain(imageMarker); expect(source).not.toMatch(/data-asset-id|\bsrc=/)
  const doc = parseCanvasDocument(duplicateCanvasLayer(parseCanvasDocument(source),'photo','copy'))
  expect(deriveCanvasBindings(doc.source)).toEqual([])
  expect(workspaceMediaReferences(doc)).toEqual(['photo','copy'].map(layer=>({layer,id,digest,kind:'image'})))
  const plan = {kind:'image',id,role:'media',workspaceImageDigest:digest,indices:[2,3]}
  expect(frameAssetPlans(doc)).toEqual([plan]); expect(frameAssetPlans(doc,kind=>kind==='video')).toEqual([])
  for (const design of [false,true]) {
    const {html} = projection(doc,design)
    expect(html).toContain('<img alt="" data-cv-media'); expect(html).toContain('object-fit:contain')
    expect(html).not.toMatch(/data-workspace-image|data-asset-id|abcdefab|\bsrc=/)
  }
  for (const extra of [{workspaceImageDigest:''},{workspaceImageDigest:digest.toUpperCase()},{workspaceImageDigest:digest+'\n'},
    {workspaceVideoDigest:digest},{kind:'svg' as const},{assetId:undefined},{assetId:'https://example.invalid/image'}]) {
    expect(()=>insertCanvasLayer(starter,{kind:'image',id:'photo',assetId:id,workspaceImageDigest:digest,...extra})).toThrow()
  }
})

it('routes a mixed document by kind and digest, independently of any legacy pin or authored URL',async()=>{
  const inert = `<!-- ${img()} --><section title='${img()}'></section><script>let s='${img()}';</script>`
  const photo = img(imageMarker,'<img src="https://example.invalid/photo" alt="untrusted">')
  const doc = parseCanvasDocument(stage(inert+img(pin).replace('"photo"','"old"')+video+photo))
  const legacy = {kind:'image',id,indices:[0],role:'media'}, shot = {kind:'video',id,indices:[1],role:'media',workspaceVideoDigest:digest},
    still = {...legacy,indices:[2],workspaceImageDigest:digest}
  expect(deriveCanvasBindings(doc.source)).toEqual([expect.objectContaining({layer:'old',id,kind:'image'})])
  expect(workspaceVideoReferences(doc)).toEqual([{layer:'clip',id,digest}])
  expect(frameAssetPlans(doc)).toEqual([legacy,shot,still])
  // Inert source-looking text may survive as text, but authored media URLs cannot become image sources.
  expect(projection(doc).html).not.toMatch(/src="https?:|example\.invalid/)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWB8AAAAASUVORK5CYII=','base64')
  const mp4 = Buffer.from('000000146674797069736f6d000000006d703432000000086d646174','hex')
  const response = (bytes:Buffer,mime:string)=>new Response(new Uint8Array(bytes),{headers:{'Content-Type':mime}})
  const mock = jest.spyOn(global,'fetch').mockResolvedValueOnce(response(png,'image/png')).mockResolvedValueOnce(response(mp4,'video/mp4'))
    .mockResolvedValueOnce(response(png,'image/png'))
  try {
    const send = jest.fn(); await loadFrameAssets(doc,scope,new AbortController().signal,send)
    const base = `/api/canvases/${id}/versions/7/`, opts = expect.objectContaining({mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',
      headers:{'X-Canvas-Expected-Actor':id,'X-Canvas-Expected-Site':id}})
    expect(mock.mock.calls).toEqual([[base+`assets/${id}`,opts],[base+`workspace-videos/${id}?digest=${digest}`,opts],[base+`workspace-images/${id}?digest=${digest}`,opts]])
    expect(send.mock.calls.map(([plan])=>plan)).toEqual([legacy,shot,still]); expect(Buffer.from(send.mock.calls[2][2])).toEqual(png)
  } finally { mock.mockRestore() }
})

it.each([
  ['mismatched kind',img(videoMarker)], ['both identities',img(`${videoMarker} ${imageMarker}`)], ['two kinds',img().replace('cv-image','cv-image cv-video')],
  ['duplicate',img(`${imageMarker} ${imageMarker}`)], ['upper-case digest',img(imageMarker.toUpperCase())], ['suffix',img(imageMarker.replace(digest,digest+'?'))],
  ['legacy root',img(`${imageMarker} ${pin}`)], ['legacy child',img(imageMarker,`<img ${pin}>`)], ['workspace child on pin',img(pin,`<img ${imageMarker}>`)],
  ['inert template marker on pin',img(pin,`<template><div ${imageMarker}></div></template>`)],
  ['source-only',img(`${imageMarker} data-out="9000"`)], ['duplicate layer id',img()+img('')],
  ['discarded token',img()+`<select><span ${imageMarker}></span></select>`], ['unowned token',img()+`<section ${imageMarker}></section>`],
])('rejects the workspace set on %s, without substituting a legacy request',(_reason,invalid)=>{
  const doc = parseCanvasDocument(stage(video+invalid))
  expect(workspaceMediaReferences(doc)).toEqual([]); expect(frameAssetPlans(doc)).toEqual([])
})

it('never falls back after denial, malformed plans or oversized/corrupt images',async()=>{
  const [plan] = frameAssetPlans(parseCanvasDocument(stage(img())))
  const send = jest.fn(), mock = jest.spyOn(global,'fetch').mockResolvedValueOnce(new Response(null,{status:403}))
    .mockResolvedValueOnce(new Response('not png',{headers:{'content-type':'image/png'}}))
    .mockResolvedValueOnce(new Response(null,{headers:{'content-type':'image/png','content-length':String(maxCanvasImageBytes+1)}}))
  try {
    const run = (plans=[plan]) => loadFrameAssetPlans(plans,scope,new AbortController().signal,send)
    await run([{...plan,workspaceImageDigest:''},{...plan,workspaceImageDigest:digest+'\n'},{...plan,workspaceVideoDigest:digest},
      {...plan,kind:'svg'},{...plan,role:'font'}]); expect(mock).not.toHaveBeenCalled()
    await run([plan,plan,plan]); expect(mock).toHaveBeenCalledTimes(3); expect(send).not.toHaveBeenCalled()
    expect(mock.mock.calls.every(([input])=>input===`/api/canvases/${id}/versions/7/workspace-images/${id}?digest=${digest}`)).toBe(true)
  } finally { mock.mockRestore() }
})