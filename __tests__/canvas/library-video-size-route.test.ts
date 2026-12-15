/** @jest-environment node */
import { createHash, randomUUID } from 'node:crypto'
import { GET } from '@/app/api/canvases/library-assets/[assetId]/video-size/route'
import { createClient } from '@/lib/supabase/server'
import { portraitClip } from './portrait-video-fixture'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ isUserClientKey: () => true }))

const actor = randomUUID(), site = randomUUID(), id = randomUUID(), object = randomUUID()
const digest = createHash('sha256').update(portraitClip).digest('hex')
const proof = { id, mime:'video/mp4', digest, bytes:portraitClip.length, object_id:object, object_version:'v7' }
const headers = { cookie: `mf_current_site_id=${site}`, 'x-canvas-expected-actor':actor, 'x-canvas-expected-site':site }
const query = `?digest=${digest}`, path = `https://workspace.test/api/canvases/library-assets/${id}/video-size`
const run = (q=query, scope:HeadersInit=headers, assetId:string=id) => GET(new Request(path+q,{headers:scope}),{params:Promise.resolve({assetId})})
const ok = (data: unknown) => ({data, error:null})
const user = jest.fn(), rpc = jest.fn(), lookup = jest.fn(), from = jest.fn(), download = jest.fn(), stream = jest.fn()
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(createClient).mockResolvedValue({auth:{getUser:user},rpc,storage:{from}})
  user.mockResolvedValue(ok({user:{id:actor, role:'authenticated'}}))
  rpc.mockImplementation((name,args) => {
    if(name==='read_canvas_features')return ok({editor:true,media:false,assistant:false})
    if(name==='canvas_workspace_videos' && args.p_site_id===site && args.p_asset_ids.length===1 && args.p_asset_ids[0]===id)return {abortSignal:lookup}
    throw Error('Unexpected RPC')
  })
  lookup.mockReturnValue(ok([proof])); from.mockReturnValue({download}); download.mockReturnValue({asStream:stream})
  stream.mockImplementation(()=>ok(new Response(new Uint8Array(portraitClip)).body))
})

test('returns only bounded geometry for the exact readable private video after rechecking its generation', async()=>{
  const response=await run()
  expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(await response.json()).toEqual({videoSize:{width:48,height:80}})
  expect(lookup).toHaveBeenCalledTimes(2); expect(from).toHaveBeenCalledWith('canvas-sources')
  expect(download).toHaveBeenCalledWith(`${site}/${id}/${digest}.mp4`,{},expect.objectContaining({redirect:'error',cache:'no-store'}))
  expect(stream.mock.invocationCallOrder[0]).toBeLessThan(lookup.mock.invocationCallOrder[1]); expect(fetch).not.toHaveBeenCalled()
})

test('requires actual authentication, matching site/actor, Canvas access, and only a valid ID and digest', async()=>{
  expect((await run(query,{})).status).toBe(401)
  for(const scope of [{...headers,'sec-fetch-site':'cross-site'}, {...headers,'x-canvas-expected-actor':randomUUID()},
    {...headers,'x-canvas-expected-site':randomUUID()}, {cookie:headers.cookie}]) expect((await run(query,scope)).status).toBe(403)
  for(const q of ['',`${query}&url=https://foreign.test`,`${query}&digest=${digest}`,'?digest=incorrect']) expect((await run(q)).status).toBe(400)
  expect((await run(query,headers,'../private')).status).toBe(400)
  rpc.mockReturnValueOnce(ok({editor:false,media:false,assistant:false})); expect((await run()).status).toBe(403)
  expect(lookup).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled()
})

test('does not derive or release private dimensions from hidden/replaced, stale or altered objects', async()=>{
  for(const rows of [[],[{...proof,digest:'a'.repeat(64)}],[{...proof,id:randomUUID()}],[{...proof,bytes:16777217}]]) {
    lookup.mockReturnValueOnce(ok(rows)); expect((await run()).ok).toBe(false)
  }
  expect(download).not.toHaveBeenCalled()
  for(const rows of [[],[{...proof,object_id:randomUUID()}],[{...proof,object_version:'v8'}]]) {
    lookup.mockReturnValueOnce(ok([proof])).mockReturnValueOnce(ok(rows)); expect((await run()).status).toBe(404)
  }
  stream.mockReturnValueOnce(ok(new Response(new Uint8Array(portraitClip.length)).body)); expect((await run()).status).toBe(404)
  const cancel=jest.fn(); stream.mockReturnValueOnce(ok(new ReadableStream({start(c){c.enqueue(new Uint8Array(portraitClip.length+1))},cancel})))
  expect((await run()).status).toBe(404);expect(cancel).toHaveBeenCalledTimes(1)
})