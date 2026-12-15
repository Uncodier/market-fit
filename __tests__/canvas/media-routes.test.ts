/** @jest-environment node */
import {createHash,randomUUID} from 'node:crypto'
import {GET as asset} from '@/app/api/canvases/[canvasId]/versions/[version]/assets/[assetId]/route'
import {GET as references} from '@/app/api/canvases/[canvasId]/versions/[version]/layers/[layerId]/references/route'
import {GET as frame} from '@/app/api/canvases/[canvasId]/versions/[version]/layers/[layerId]/references/[referenceId]/frame/route'
import {createClient} from '@/lib/supabase/server'
jest.mock('server-only',()=>({}),{virtual:true})
jest.mock('@/lib/supabase/server',()=>({createClient:jest.fn()}))
jest.mock('@/lib/auth/delegated-user',()=>({isUserClientKey:()=>true}))
const site=randomUUID(),actor=randomUUID(),value={canvasId:randomUUID(),version:'2',assetId:randomUUID(),layerId:'clip',referenceId:randomUUID()},ctx={params:Promise.resolve(value)}
const get=(suffix='',headers={})=>new Request(`https://workspace.test/api/canvases/${value.canvasId}${suffix}`,{headers:{cookie:`mf_current_site_id=${site}`,...headers}})
const blob=Buffer.from('<html>Plain attachment.</html>'),digest=(v:Buffer)=>createHash('sha256').update(v).digest('hex')
const pin={bytes:blob.length,digest:digest(blob),ext:'bin',mime:'application/octet-stream'},flags={editor:true,assistant:false,media:true}
const page={items:[],coverage:[],reason:null,status:'queued',audio:'unknown',next_cursor:null}
const rpc=jest.fn(),auth=jest.fn(),download=jest.fn(),asStream=jest.fn(),from=jest.fn()
const stream=(b:Buffer)=>asStream.mockResolvedValue({data:new ReadableStream({start(c){c.enqueue(b);c.close()}})})
beforeEach(()=>{
  jest.resetAllMocks();jest.mocked(createClient).mockResolvedValue({auth:{getUser:auth},rpc,storage:{from}})
  auth.mockResolvedValue({data:{user:{id:actor,role:'authenticated'}}});rpc.mockImplementation(async n=>({data:n==='read_canvas_features'?flags:pin}))
  from.mockReturnValue({download});download.mockReturnValue({asStream});stream(blob)
})
test('only the exact signed-in site and revision pin can return verified private bytes; active/unknown attachments do not execute',async()=>{
  const res=await asset(get(),ctx);expect(res.status).toBe(200);expect(res.headers.get('content-disposition')).toContain('attachment');expect(res.headers.get('content-security-policy')).toContain('sandbox')
  expect(res.headers.get('cache-control')).toContain('private, no-store');expect(await res.text()).toBe(blob.toString())
  expect(download).toHaveBeenCalledWith(`${site}/${value.assetId}/${pin.digest}.bin`,{},expect.objectContaining({redirect:'error',cache:'no-store'}))
  expect(rpc).toHaveBeenLastCalledWith('canvas_asset_pin',{p_site_id:site,p_canvas_id:value.canvasId,p_version:2,p_asset_id:value.assetId})
  stream(Buffer.from('Not the same private source.'));expect((await asset(get(),ctx)).ok).toBe(false)
  stream(blob);rpc.mockResolvedValueOnce({data:flags}).mockResolvedValueOnce({data:pin}).mockResolvedValueOnce({data:{error:{code:'not_found'}}})
  const revoked=await asset(get(),ctx);expect(revoked.status).toBe(404);expect(await revoked.text()).not.toContain(blob.toString())
})
test('ACL, missing feature and invalid scope or range stop reads; metadata retrieval never starts work',async()=>{
  expect((await frame(get('',{'x-canvas-expected-actor':site}),ctx)).status).toBe(403);expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({data:{...flags,media:false}});expect((await references(get(),ctx)).status).toBe(404)
  expect((await references(get('?from_ms=10&to_ms=9'),ctx)).status).toBe(400)
  expect((await references(get('?site_id='+site),ctx)).status).toBe(400)
  rpc.mockResolvedValueOnce({data:flags}).mockResolvedValueOnce({data:{...page,locator:'private'}})
  expect(await (await references(get(),ctx)).json()).toEqual(page);expect(rpc.mock.calls.every(([n])=>['read_canvas_features','canvas_media_references'].includes(n))).toBe(true)
  expect(from).not.toHaveBeenCalled()
})
test('frame returns only the protected bytes resolved for its layer, not a redirect or storage URL',async()=>{
  const b=Buffer.from([255,216,255,217]),pixels={jpeg:b.toString('base64'),sha256:digest(b)}
  rpc.mockResolvedValueOnce({data:flags}).mockResolvedValueOnce({data:pixels});const res=await frame(get(),ctx)
  expect(res.status).toBe(200);expect(res.headers.get('content-type')).toBe('image/jpeg');expect(res.headers.get('location')).toBeNull();expect(Buffer.from(await res.arrayBuffer())).toEqual(b)
  expect(rpc).toHaveBeenLastCalledWith('canvas_media_frame',{p_site_id:site,p_canvas_id:value.canvasId,p_version:2,p_layer_id:'clip',p_reference_id:value.referenceId})
  rpc.mockResolvedValueOnce({data:flags}).mockResolvedValueOnce({data:{...pixels,sha256:pin.digest}});expect((await frame(get(),ctx)).status).toBe(503)
})