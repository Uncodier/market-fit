/** @jest-environment node */
import { frameAssetBytes, frameAssetPlans, loadFrameAssets } from '@/lib/canvas/frame-assets'
import { createCanvasStarter, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { frameSelection } from '@/lib/canvas/frame-document'
import { projection } from '@/lib/canvas/projection'

const id='00000000-0000-4000-8000-000000000001', scope={actorId:id,siteId:id,canvasId:id,version:2}
const svg='<svg viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><script>disabled()</script><circle cx="5" cy="5" r="3" fill="red" onclick="disabled()"/><image href="https://example.invalid/absent"/></svg>'
const starter=parseCanvasDocument(createCanvasStarter({title:'Sample'}))
const doc=parseCanvasDocument(insertCanvasLayer(starter,{id:'vector',kind:'svg',assetId:id}))

it('never supplies original SVG, unknown attachments, mismatched MIME, animated/unbounded rasters or oversize fonts',()=>{
  const b=new TextEncoder().encode(svg)
  const visual=new TextDecoder().decode(frameAssetBytes('svg','image/svg+xml',b));expect(visual).toContain('<circle');expect(visual).not.toMatch(/(?:href|onclick|script|example\.invalid)/)
  const giant=new TextEncoder().encode('<svg width="99999" height="99999" style="width:99999px"><rect width="10" height="10"/></svg>')
  expect(new TextDecoder().decode(frameAssetBytes('svg','image/svg+xml',giant))).toContain('width="4096" height="4096" viewBox="0 0 99999 99999"')
  expect(()=>frameAssetBytes('image','image/jpeg',b)).toThrow();expect(()=>frameAssetBytes('font','font/woff2',new Uint8Array([119,79,70,50]))).toThrow()
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWB8AAAAASUVORK5CYII=','base64')
  expect(frameAssetBytes('image','image/png',png).byteLength).toBe(png.length)
  png.writeUInt32BE(65535,16);expect(()=>frameAssetBytes('image','image/png',png)).toThrow(/dimensions/)
})

it('bounds fetch targets to the pinned same-origin path; checks scope & serving MIME; no retries on denial',async()=>{
  const send=jest.fn(), original=global.fetch
  const mock=jest.fn(async()=>new Response(svg,{headers:{'Content-Type':'image/svg+xml'}}));global.fetch=mock
  try {
    expect(frameAssetPlans(doc)).toEqual([{id,role:'media',kind:'svg',indices:[2]}]);const signal=new AbortController().signal
    await loadFrameAssets(doc,scope,signal,send);expect(mock).toHaveBeenCalledWith(`/api/canvases/${id}/versions/2/assets/${id}`,expect.objectContaining({redirect:'error',mode:'same-origin',credentials:'same-origin',headers:{'X-Canvas-Expected-Actor':id,'X-Canvas-Expected-Site':id}}));expect(send).toHaveBeenCalledTimes(1)
    mock.mockResolvedValueOnce(new Response(null,{status:403}));await loadFrameAssets(doc,scope,signal,send)
    mock.mockResolvedValueOnce(new Response(svg,{headers:{'Content-Type':'text/html'}}));await loadFrameAssets(doc,scope,signal,send)
    await loadFrameAssets(doc,{...scope,canvasId:'https://example.invalid/'},signal,send);expect(send).toHaveBeenCalledTimes(1);expect(mock).toHaveBeenCalledTimes(3)
  } finally {global.fetch=original}
})

it('validates index-only, frame-scoped selection hints and never accepts actions in Preview',()=>{
  expect(frameSelection(starter,'design','abc',['abc','select',1,-1])).toMatchObject({id:'headline'})
  for(const msg of [['other','select',1,-1],['abc','select',22,-1],['abc','select',1,42],['abc','save',1,-1],Array(6).fill('abc')]) expect(frameSelection(starter,'design','abc',msg)).toBeNull()
  expect(frameSelection(starter,'preview','abc',['abc','select',1,-1])).toBeNull()
})

it('projects inert custom HTML/CSS and SVG without copying navigation attributes, submitted controls or external resources',()=>{
  const doc=parseCanvasDocument(`<style>.welcome{color:green;background:url(https://example.invalid/x)}</style><body><section class="welcome"><a href="https://example.invalid/"><b>Welcome</b></a>${svg}<form><input></form><meta http-equiv="refresh" content="1;url=https://example.invalid/nav"><iframe srcdoc="hello"></iframe></section></body>`)
  const {html,css}=projection(doc);expect(html).toContain('<b>Welcome</b>');expect(html).toContain('<circle');expect(css).toContain('color:green');expect(html+css).not.toMatch(/(?:example\.invalid|<iframe|href|script|http-equiv|srcdoc|onclick|<form|<input)/)
})