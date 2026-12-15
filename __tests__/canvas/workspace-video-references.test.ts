/** @jest-environment node */
import { deriveCanvasBindings } from '@/lib/canvas/binding-manifest'
import { splitCanvasClip } from '@/lib/canvas/clip-operations'
import { insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { frameAssetPlans, loadFrameAssetPlans, loadFrameAssets } from '@/lib/canvas/frame-assets'
import { projection } from '@/lib/canvas/projection'
import { maxCanvasVideoBytes } from '@/lib/canvas/source-formats'
import { workspaceVideoReferences } from '@/lib/canvas/workspace-video-references'

const id='abcdefab-0000-4000-8000-000000000007', digest='f0'.repeat(32)
const marker=`data-workspace-video="${id}:${digest}"`, pin=`data-asset-id="${id}"`
const stage=(clips:string)=>`<main class="cv-stage" data-cv-runtime="1" data-width="320" data-height="180" data-duration-ms="5000">${clips}</main>`
const clip=(attrs=marker,inner='')=>`<div class="cv-layer cv-video" data-layer-id="clip" ${attrs}>${inner}</div>`
const scope={siteId:id,actorId:id,canvasId:id,version:3}

it('keeps playback references through timeline edits without emitting legacy bindings or projection credentials',()=>{
  const source=insertCanvasLayer(parseCanvasDocument(stage('')),{id:'clip',kind:'video',assetId:id,workspaceVideoDigest:digest})
  expect(source).toContain(marker);expect(source).not.toContain('data-asset-id')
  const split=splitCanvasClip(parseCanvasDocument(source),'clip',1200,'split')
  const doc=parseCanvasDocument(split)
  expect(deriveCanvasBindings(split)).toEqual([])
  expect(workspaceVideoReferences(doc)).toEqual(['clip','split'].map(layer=>({layer,id,digest})))
  expect(frameAssetPlans(doc)).toEqual([{kind:'video',role:'media',id,workspaceVideoDigest:digest,indices:[0,1]}])
  expect(projection(doc).html).toContain('<video muted playsinline'); expect(projection(doc).html).not.toMatch(/data-workspace-video|abcdefab/)
  for(const changes of [{kind:'image' as const},{workspaceVideoDigest:'F'.repeat(64)},{assetId:undefined}]) {
    expect(()=>insertCanvasLayer(doc,{id:'next',kind:'video',assetId:id,workspaceVideoDigest:digest,...changes})).toThrow('Invalid workspace video reference.')
  }
})

it.each([
  ['wrong kind',stage(clip().replace('cv-video','cv-audio'))], ['duplicate kind',stage(clip().replace('cv-video','cv-video cv-svg'))],
  ['bad digest',stage(clip(marker.toUpperCase()))], ['duplicate marker',stage(clip(`${marker} ${marker}`))],
  ['duplicate ID',stage(clip()+clip(''))], ['nested only',stage(clip('',`<video ${marker}></video>`))],
  ['unowned marker',stage(clip()+`<article ${marker}></article>`)], ['dropped tag',stage(clip()+`<select><span ${marker}></span></select>`)],
  ['unfinished tag',stage(clip())+`<img ${marker}`], ['repaired table',stage(clip()+`<table>bad<tr><td></td></tr></table>`)],
  ['nested template',stage(clip()+`<template><template><div ${marker}></div></template></template>`)],
  ['ambiguous style',stage(clip(`${marker} style="--x:auto"`))], ['blocked ancestor',`<form>${stage(clip())}</form>`],
  ['root pin',stage(clip(`${marker} ${pin}`))], ['child pin',stage(clip(marker,`<video ${pin}></video>`))],
  ['child workspace marker on a pin',stage(clip(pin,`<video ${marker}></video>`))],
])('does not read ambiguous media or fall back to /assets: %s',(_reason,html)=>{
  const doc=parseCanvasDocument(html)
  expect(workspaceVideoReferences(doc)).toEqual([]); expect(frameAssetPlans(doc)).toEqual([])
})

it('separates coexisting pinned and workspace videos even with the same id; ignores inert marker text',async()=>{
  const fake=`<!-- ${clip()} --><section title='${clip()}'></section><script>const sample='${clip()}';</script>`
  const doc=parseCanvasDocument(stage(fake+clip(pin).replace('id="clip"','id="old"')+clip()))
  const legacy={id,kind:'video',role:'media',indices:[0]}, workspace={...legacy,indices:[1],workspaceVideoDigest:digest}
  expect(frameAssetPlans(doc)).toEqual([legacy,workspace]);expect(deriveCanvasBindings(doc.source)).toHaveLength(1)
  const send=jest.fn(),original=global.fetch, bytes=Buffer.from('000000146674797069736f6d000000006d703432000000086d646174','hex')
  const mock=jest.fn(async()=>new Response(bytes,{headers:{'Content-Type':'video/mp4'}}));global.fetch=mock
  try {
    await loadFrameAssets(doc,scope,new AbortController().signal,send)
    const root=`/api/canvases/${id}/versions/3/`, options=expect.objectContaining({mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',
      headers:{'X-Canvas-Expected-Site':id,'X-Canvas-Expected-Actor':id}})
    expect(mock.mock.calls).toEqual([[root+`assets/${id}`,options],[root+`workspace-videos/${id}?digest=${digest}`,options]])
    expect(send).toHaveBeenCalledTimes(2);expect(send).toHaveBeenLastCalledWith(workspace,'video/mp4',expect.any(ArrayBuffer))
  } finally { global.fetch=original }
})

it('never retries another endpoint, admits invalid bytes, or resets stream budgets for workspace reads',async()=>{
  const plan=frameAssetPlans(parseCanvasDocument(stage(clip())))[0],send=jest.fn(),original=global.fetch
  const mock=jest.fn(async()=>new Response(null,{status:403})); global.fetch=mock
  try {
    const run=(plans=[plan])=>loadFrameAssetPlans(plans,scope,new AbortController().signal,send)
    await run([{...plan,workspaceVideoDigest:`${digest}&foo`},{...plan,kind:'audio'}]); expect(mock).not.toHaveBeenCalled()
    await run(); expect(mock).toHaveBeenCalledTimes(1)
    mock.mockResolvedValueOnce(new Response('not video',{headers:{'content-type':'video/mp4'}}));await run()
    mock.mockImplementation(async()=>new Response(null,{headers:{'content-length':String(maxCanvasVideoBytes+1),'content-type':'video/mp4'}}))
    await run([plan,plan,plan]);expect(mock).toHaveBeenCalledTimes(4);expect(send).not.toHaveBeenCalled()
  } finally {global.fetch=original}
})