/** @jest-environment node */
import { createHash, randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { GET } from '@/app/api/canvases/[canvasId]/versions/[version]/workspace-images/[assetId]/route'
import { maxCanvasImageBytes } from '@/lib/canvas/source-formats'
import { createClient } from '@/lib/supabase/server'

jest.mock('server-only', () => ({}), { virtual:true })
jest.mock('@/lib/supabase/server', () => ({createClient:jest.fn()}))
jest.mock('@/lib/auth/delegated-user', () => ({isUserClientKey:()=>true}))

const site=randomUUID(), actor=randomUUID(), canvasId=randomUUID(), assetId=randomUUID(), objectId=randomUUID()
const params:{canvasId:string;version:string;assetId:string}={canvasId,assetId,version:'2'}
const url=`https://workspace.test/api/canvases/${canvasId}/versions/2/workspace-images/${assetId}`
const scope={cookie:`mf_current_site_id=${site}`,'x-canvas-expected-site':site,'x-canvas-expected-actor':actor}
const hash=(input:string|Buffer)=>createHash('sha256').update(input).digest('hex')
const marker=(digest:string)=>`data-workspace-image="${assetId}:${digest}"`
const image=(digest:string)=>`<div class="cv-layer cv-image" data-layer-id="still" ${marker(digest)}></div>`
const clip=(digest:string)=>`<div class="cv-layer cv-video" data-layer-id="clip" data-workspace-video="${assetId}:${digest}"></div>`
const stage=(inner:string)=>`<main class="cv-stage" data-cv-runtime="1" data-width="320" data-height="180" data-duration-ms="5000">${inner}</main>`
const snapshot=(html:string)=>({html,canvas_id:canvasId,version:2,head_version:7,title:'Still',bytes:Buffer.byteLength(html),sha256:hash(html),
  archived_at:null,runtime_version:'1',width:320,height:180,duration_ms:5000,permissions:{insert:false,update:false,delete:false}})
const source=(bytes:Buffer,mime:string)=>({id:assetId,digest:hash(bytes),bytes:bytes.length,mime,object_id:objectId,object_version:'first'})
const ok=(data:unknown)=>({data,error:null})
const flags={editor:true,media:false,assistant:false}
const getUser=jest.fn(), rpc=jest.fn(), revision=jest.fn(), images=jest.fn(), bucket=jest.fn(), download=jest.fn(), asStream=jest.fn()
let png:Buffer, digest:string

function run(query=`?digest=${digest}`,headers:HeadersInit=scope,path=params) {
  return GET(new Request(url+query,{headers}),{params:Promise.resolve(path)})
}
function arrange(bytes:Buffer,mime:string) {
  const src=source(bytes,mime)
  revision.mockResolvedValue(ok(snapshot(stage(image(src.digest)+clip(src.digest)))))
  images.mockResolvedValue(ok([src]))
  asStream.mockImplementation(()=>ok(new ReadableStream({ start(c){c.enqueue(bytes);c.close()} })))
}
beforeAll(async()=>{
  png=await sharp({create:{width:4,height:6,channels:3,background:'#149267'}}).png().toBuffer(); digest=hash(png)
})
beforeEach(()=>{
  jest.resetAllMocks()
  jest.mocked(createClient).mockResolvedValue({auth:{getUser},rpc,storage:{from:bucket}})
  getUser.mockResolvedValue({data:{user:{id:actor,role:'authenticated'}}})
  rpc.mockImplementation(name=>{
    switch(name) {
      case 'read_canvas_features': return ok(flags)
      case 'canvas_snapshot': return revision()
      case 'canvas_workspace_images': return {abortSignal:images}
      default: throw Error('Unexpected RPC')
    }
  })
  bucket.mockReturnValue({download}); download.mockReturnValue({asStream}); arrange(png,'image/png')
})

it.each([['png','png'],['jpeg','jpg'],['webp','webp']] as const)('serves original static %s bytes after two scoped reads of the historical revision and current source',async(format,ext)=>{
  const bytes=await sharp(png).toFormat(format).toBuffer(), mime=`image/${format}`, digest=hash(bytes)
  arrange(bytes,mime)
  const result=await run(`?digest=${digest}`)
  expect(result.status).toBe(200); expect(Buffer.from(await result.arrayBuffer())).toEqual(bytes)
  expect(Object.fromEntries(result.headers)).toMatchObject({'content-type':mime,'content-length':String(bytes.length),'content-disposition':'inline',
    'cache-control':'private, no-store','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff','referrer-policy':'no-referrer',
    'content-security-policy':expect.stringContaining('sandbox')})
  expect(result.headers.get('location')).toBeNull(); expect(createClient).toHaveBeenCalledWith(true)
  const rev=['canvas_snapshot',{p_site_id:site,p_canvas_id:canvasId,p_version:2}], asset=['canvas_workspace_images',{p_site_id:site,p_asset_ids:[assetId]}]
  expect(rpc.mock.calls).toEqual([['read_canvas_features',{p_site_id:site}],rev,asset,rev,asset])
  expect(bucket.mock.calls).toEqual([['canvas-sources']]); expect(download.mock.calls).toEqual([
    [`${site}/${assetId}/${digest}.${ext}`,{},expect.objectContaining({signal:expect.any(AbortSignal),redirect:'error',cache:'no-store'})],
  ]); expect(fetch).not.toHaveBeenCalled()
})

it('denies anonymous, foreign/stale, demo, cross-origin and unauthorized readers before inspecting revision or asset',async()=>{
  expect((await run(undefined,{})).status).toBe(401)
  getUser.mockResolvedValueOnce({data:{user:null}}); expect((await run()).status).toBe(401)
  for(const headers of [{cookie:scope.cookie},{...scope,'x-canvas-expected-actor':randomUUID()},{...scope,'x-canvas-expected-site':randomUUID()},
    {...scope,cookie:`mf_current_site_id=${randomUUID()}`},{...scope,cookie:`${scope.cookie}; market_fit_demo_site_id=demo-workspace`},
    {...scope,'sec-fetch-site':'cross-site'},{...scope,host:'workspace.test',origin:'https://other.test'}]) {
    expect((await run(undefined,headers)).status).toBe(403)
  }
  rpc.mockReturnValueOnce(ok({...flags,editor:false})); expect((await run()).status).toBe(403)
  expect(revision).not.toHaveBeenCalled(); expect(images).not.toHaveBeenCalled(); expect(bucket).not.toHaveBeenCalled()
})

it('accepts only valid path IDs, version and a single lowercase digest; no read target can be supplied',async()=>{
  for (const query of ['',`?digest=${digest.toUpperCase()}`,`?digest=${digest}%0A`,`?digest=${digest}&digest=${digest}`,`?digest=${digest}&url=https://other.test`]) {
    expect((await run(query)).status).toBe(400)
  }
  for(const change of [{version:'0'},{assetId:'../other'},{canvasId:'fake'}]) expect((await run(undefined,scope,{...params,...change})).status).toBe(400)
  expect(revision).not.toHaveBeenCalled(); expect(images).not.toHaveBeenCalled(); expect(download).not.toHaveBeenCalled()
})

it('requires an actual image marker in this exact visible revision, never a legacy pin, other kind, child, URL or comment',async()=>{
  revision.mockResolvedValueOnce(ok({error:{code:'forbidden'}})); expect((await run()).status).toBe(403)
  revision.mockResolvedValueOnce(ok({error:{code:'not_found'}})); expect((await run()).status).toBe(404)
  for (const html of [clip(digest),image(digest).replace(marker(digest),`data-asset-id="${assetId}"`),image('a'.repeat(64)),
    image(digest).replace(assetId,randomUUID()),`<img src="${url}?digest=${digest}">`,`<!-- ${image(digest)} -->`,
    image(digest).replace(marker(digest),'').replace('</div>',`<img ${marker(digest)}></div>`)]) {
    revision.mockResolvedValueOnce(ok(snapshot(stage(html)))); expect((await run()).status).toBe(404)
  }
  revision.mockResolvedValueOnce(ok({...snapshot(stage(image(digest))),version:7})); expect((await run()).ok).toBe(false)
  expect(images).not.toHaveBeenCalled(); expect(download).not.toHaveBeenCalled()
})

it('refuses unavailable, oversized or non-raster sources before any privileged bytes are read',async()=>{
  const valid=source(png,'image/png')
  for(const rows of [[],[{...valid,id:randomUUID()}],[{...valid,digest:'0'.repeat(64)}],[{...valid,bytes:maxCanvasImageBytes+1}],
    [valid,valid],[{...valid,mime:'image/svg+xml'}],[{...valid,mime:'video/mp4'}]]) {
    images.mockResolvedValueOnce(ok(rows)); expect((await run()).ok).toBe(false)
  }
  images.mockResolvedValueOnce({data:null,error:{code:'42501'}}); expect((await run()).status).toBe(403)
  expect(bucket).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('does not release truncated, changed or misclassified bytes',async()=>{
  for (const bytes of [png.subarray(0,-1),Buffer.alloc(png.length)]) {
    asStream.mockImplementationOnce(()=>ok(new ReadableStream({start(c){c.enqueue(bytes);c.close()}})))
    expect((await run()).status).toBe(404)
  }
  arrange(png,'image/jpeg'); expect((await run()).status).toBe(404)
  expect(revision).toHaveBeenCalledTimes(3); expect(fetch).not.toHaveBeenCalled()
})

it.each(['hidden revision','changed revision','hidden asset','new object','new generation'])('discards decoded pixels after %s',async(reason)=>{
  const before=source(png,'image/png')
  asStream.mockImplementationOnce(()=>ok(new ReadableStream({ start(c){
    c.enqueue(png); c.close()
    if(reason==='hidden revision') revision.mockResolvedValue(ok({error:{code:'not_found'}}))
    if(reason==='changed revision') revision.mockResolvedValue(ok(snapshot(stage(clip(digest)))))
    if(reason==='hidden asset') images.mockResolvedValue(ok([]))
    if(reason==='new object') images.mockResolvedValue(ok([{...before,object_id:randomUUID()}]))
    if(reason==='new generation') images.mockResolvedValue(ok([{...before,object_version:'second'}]))
  }})))
  const result=await run()
  expect(download).toHaveBeenCalledTimes(1); expect(result.status).toBe(404); expect(result.headers.get('cache-control')).toBe('private, no-store')
  expect(await result.json()).toEqual({error:{code:'not_found',message:'Canvas resource unavailable.'}})
})