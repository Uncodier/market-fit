/** @jest-environment node */
import {createHash} from 'node:crypto'
import {setImmediate as nextTurn} from 'node:timers/promises'
import sharp from 'sharp'
import {GET,POST} from '@/app/api/canvases/library-assets/route'
import {createClient} from '@/lib/supabase/server'
import {sourceAttester,sourceAttesterConfigured} from '@/lib/canvas/media/attestation'
jest.mock('server-only',()=>({}),{virtual:true})

jest.mock('@/lib/supabase/server',()=>({createClient:jest.fn()}))
jest.mock('@/lib/canvas/media/attestation',()=>({sourceAttester:jest.fn(),sourceAttesterConfigured:jest.fn()}))
jest.mock('@/lib/auth/delegated-user',()=>({isUserClientKey:()=>true}))
const site='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002'
const id='00000000-0000-4000-8000-000000000003',url='https://workspace.test/api/canvases/library-assets'
const body='<p>notes</p>',name='Notes.html',mime='application/octet-stream',digest=createHash('sha256').update(body).digest('hex')
const path=`${site}/${id}/${digest}.bin`
const proof = {id:'00000000-0000-4000-8000-000000000004',version:'storage-v7'}
const source = {p_site_id:site,p_asset_id:id}
const slot = {...source,p_object:proof.id,p_generation:proof.version}
const ok = (data:unknown) => ({data,error:null})
const getUser=jest.fn(),rpc=jest.fn(),from=jest.fn(),upload=jest.fn(),download=jest.fn(),asStream=jest.fn()
const prepare=jest.fn(),attestRpc=jest.fn(),verify=jest.fn()
function request(extra:Record<string,string>={}) {
  return new Request(url,{method:'POST',body,headers:{cookie:`mf_current_site_id=${site}`,origin:'https://workspace.test',host:'workspace.test',
    'idempotency-key':id,'content-type':'text/html','x-canvas-filename':name,...extra}})
}
function stream(bytes:string,keepOpen=false) {
  const cancel=jest.fn()
  asStream.mockResolvedValue({data:new ReadableStream({start(c){c.enqueue(Buffer.from(bytes));if(!keepOpen)c.close()},cancel})})
  return cancel
}
beforeEach(()=>{
  jest.resetAllMocks(); getUser.mockResolvedValue({data:{user:{id:actor,role:'authenticated'}}})
  jest.mocked(sourceAttesterConfigured).mockReturnValue(true)
  jest.mocked(createClient).mockResolvedValue({auth:{getUser},rpc,storage:{from}})
  prepare.mockResolvedValue(ok(proof)); verify.mockResolvedValue(ok(true)); attestRpc.mockResolvedValue(ok(true))
  rpc.mockImplementation(async (n,args) => {
    switch (n) {
      case 'read_canvas_features': return ok({editor:true,assistant:false,media:false})
      case 'canvas_source_library': return ok({can_upload:true})
      case 'canvas_admit_source': return ok({id,name,mime})
      case 'canvas_source_generation': return prepare(args)
      case 'canvas_verify_source': return verify(args)
      default: throw new Error('Unexpected user RPC')
    }
  })
  jest.mocked(sourceAttester).mockReturnValue({rpc:attestRpc} as unknown as ReturnType<typeof sourceAttester>);stream(body)
  from.mockReturnValue({upload,download});download.mockReturnValue({asStream});upload.mockResolvedValue({error:null})
})

test('public and stale workspace requests return no source or asset metadata, without reaching storage',async()=>{
  for(const response of [await GET(new Request(url)),await POST(request({'x-canvas-expected-site':actor}))]) {
    expect([401,403]).toContain(response.status);expect(response.headers.get('cache-control')).toContain('no-store')
    expect(await response.text()).not.toContain(name)
  }
  expect(rpc).not.toHaveBeenCalled();expect(from).not.toHaveBeenCalled()
})
test('waits for user preparation, the complete stored bytes, slot attestation and native-user consumption, in order', async () => {
  const prepared = Promise.withResolvers<ReturnType<typeof ok>>()
  const attested = Promise.withResolvers<ReturnType<typeof ok>>()
  const verified = Promise.withResolvers<ReturnType<typeof ok>>()
  prepare.mockReturnValueOnce(prepared.promise)
  attestRpc.mockReturnValueOnce(attested.promise)
  verify.mockReturnValueOnce(verified.promise)
  let stored!: ReadableStreamDefaultController<Uint8Array>
  asStream.mockResolvedValueOnce(ok(new ReadableStream<Uint8Array>({start(c) { stored = c; c.enqueue(Buffer.from(body)) }})))

  const finished = jest.fn((response: Response) => response)
  const pending = POST(request()).then(finished)
  await nextTurn()
  expect(createClient).toHaveBeenCalledWith(true)
  expect(rpc).toHaveBeenCalledWith('canvas_admit_source',{...source,p_name:name,p_digest:digest,p_ext:'bin',p_mime:mime,p_size:body.length})
  expect(from).toHaveBeenCalledWith('canvas-sources')
  expect(upload).toHaveBeenCalledWith(path,Buffer.from(body),{contentType:mime,cacheControl:'0',upsert:false})
  expect(prepare.mock.calls).toEqual([[source]])
  expect(upload.mock.invocationCallOrder[0]).toBeLessThan(prepare.mock.invocationCallOrder[0])
  expect(download).not.toHaveBeenCalled()

  prepared.resolve(ok(proof))
  await nextTurn()
  expect(download).toHaveBeenCalledWith(path,{},expect.objectContaining({cache:'no-store',redirect:'error'}))
  expect(asStream).toHaveBeenCalledTimes(1)
  expect(sourceAttester).not.toHaveBeenCalled()
  stored.close()
  await nextTurn()
  expect(attestRpc.mock.calls).toEqual([['canvas_attest_source',{...slot,p_actor:actor,p_digest:digest,p_mime:mime,p_size:body.length}]])
  expect(verify).not.toHaveBeenCalled()

  attested.resolve(ok(true))
  await nextTurn()
  expect(rpc).toHaveBeenLastCalledWith('canvas_verify_source',slot)
  expect(finished).not.toHaveBeenCalled()
  verified.resolve(ok(true))
  const response = await pending
  expect(response.status).toBe(201)
  expect(await response.json()).toEqual({id,name,mime,kind:'file'})
  expect(createClient).toHaveBeenCalledTimes(1)
  expect(sourceAttester).toHaveBeenCalledTimes(1)
  expect(rpc.mock.calls.map(([n]) => n)).toEqual(['read_canvas_features','canvas_source_library','canvas_admit_source','canvas_source_generation','canvas_verify_source'])
})
test('an HTML upload still requires the legacy attester, before reading or writing bytes', async()=>{
  jest.mocked(sourceAttesterConfigured).mockReturnValue(false)
  const req=request()
  const res=await POST(req)
  expect(res.status).toBe(503);expect((await res.json()).error.message).toContain('static PNG, JPEG, or WebP')
  expect(req.bodyUsed).toBe(false);expect(from).not.toHaveBeenCalled();expect(sourceAttester).not.toHaveBeenCalled()
})

test.each([[false,false],[true,false],[true,true]])('routes image uploads with configured attester=%s and workspace preference=%s',async(configured,workspace)=>{
  const bytes=await sharp({create:{width:8,height:3,channels:3,background:'blue'}}).png().toBuffer()
  const hash=createHash('sha256').update(bytes).digest('hex'), imageName='Banner.png', imageMime='image/png'
  jest.mocked(sourceAttesterConfigured).mockReturnValue(configured)
  rpc.mockImplementation(method=>{
    switch(method){
      case 'read_canvas_features':return ok({editor:true,media:false,assistant:false})
      case 'canvas_source_library':return ok({can_upload:true})
      case 'canvas_admit_source':return ok({id,name:imageName,mime:imageMime})
      case 'canvas_source_generation':return ok(proof)
      case 'canvas_verify_source':return ok(true)
      case 'canvas_workspace_images':return {abortSignal:()=>ok([{id,digest:hash,mime:imageMime,bytes:bytes.length,object_id:proof.id,object_version:proof.version}])}
      default:throw Error('Unexpected RPC')
    }
  })
  asStream.mockResolvedValue(ok(new Response(new Uint8Array(bytes)).body))
  const headers=request({'content-type':imageMime,'x-canvas-filename':imageName}).headers
  if(workspace)headers.set('x-canvas-image-mode','workspace')
  const res=await POST(new Request(url,{method:'POST',headers,body:new Uint8Array(bytes)}))
  expect(res.status).toBe(201)
  const ordinary=!configured || workspace
  expect(await res.json()).toEqual({id,name:imageName,kind:'image',mime:imageMime,...(ordinary&&{workspaceImageDigest:hash,imageSize:{width:8,height:3}})})
  expect(sourceAttester).toHaveBeenCalledTimes(ordinary?0:1)
})

test('bounds ordinary image intake and rejects unknown modes and mismatched types before storage',async()=>{
  jest.mocked(sourceAttesterConfigured).mockReturnValue(false)
  const header={'content-type':'image/png','x-canvas-filename':'still.png'}
  const tooBig=request({...header,'content-length':String(8*1048576+1)})
  expect((await POST(tooBig)).status).toBe(413);expect(tooBig.bodyUsed).toBe(false)
  expect((await POST(request({...header,'x-canvas-image-mode':'other'}))).status).toBe(400)
  expect((await POST(request(header))).status).toBe(422);expect(from).not.toHaveBeenCalled()
})
test('reconciles an ambiguous upload against the exact bytes and stops at the original size',async()=>{
  upload.mockResolvedValue({error:{status:409}});stream(body)
  expect((await POST(request())).status).toBe(201)
  expect(download).toHaveBeenCalledWith(path,{},expect.objectContaining({cache:'no-store',redirect:'error'}))
  stream(body.toUpperCase());expect((await POST(request())).status).toBe(503)
  const cancel=stream('longer than notes',true);expect((await POST(request())).status).toBe(503);expect(cancel).toHaveBeenCalledTimes(1)
  upload.mockResolvedValue({error:{status:403}});expect((await POST(request())).status).toBe(403);expect(download).toHaveBeenCalledTimes(3)
  expect(attestRpc).toHaveBeenCalledTimes(1);expect(verify).toHaveBeenCalledTimes(1)
})

test.each(['generation replaced','RLS access revoked'])('refuses completion when %s after streaming', async change => {
  let generation = proof.version, visible = true
  attestRpc.mockImplementationOnce(async () => {
    if (change === 'generation replaced') generation = 'storage-v8'
    else visible = false
    return ok(true) // The attester confirms the prepared slot in either case.
  })
  verify.mockImplementationOnce(async args => visible
    ? ok(args.p_generation === generation)
    : {data:null,error:{code:'42501',message:'private policy detail'}})

  const response = await POST(request())
  expect(response.status).toBe(visible ? 503 : 403)
  expect(await response.json()).toEqual({error: visible
    ? {code:'unavailable',message:'Canvas is temporarily unavailable.'}
    : {code:'forbidden',message:'Canvas access denied.'}})
  expect(verify.mock.calls).toEqual([[slot]])
  expect(prepare).toHaveBeenCalledTimes(1)
  expect(attestRpc).toHaveBeenCalledTimes(1)
})

test.each([
  ['invalid object ID', ok({...proof,id:'not-a-uuid'})],
  ['missing generation', ok({id:proof.id})],
  ['empty generation', ok({...proof,version:''})],
  ['blank generation', ok({...proof,version:'  '})],
  ['oversized generation', ok({...proof,version:'x'.repeat(201)})],
  ['array of proofs', ok([proof])],
  ['proof containing an error', ok({...proof,error:{code:'forbidden'}})],
  ['proof alongside an RPC error', {data:proof,error:{message:'private error'}}],
])('rejects %s from preparation before reading or endorsing bytes', async (_label, result) => {
  prepare.mockResolvedValueOnce(result)
  expect((await POST(request())).status).toBe(503)
  expect(download).not.toHaveBeenCalled()
  expect(sourceAttester).not.toHaveBeenCalled()
  expect(verify).not.toHaveBeenCalled()
})

describe.each([
  {phase:'attestation',stage:attestRpc,verifyCalls:0},
  {phase:'user verification',stage:verify,verifyCalls:1},
])('$phase', ({stage,verifyCalls}) => {
  test.each([
    ['false', ok(false)],
    ['missing result', ok(null)],
    ['string result', ok('true')],
    ['wrapped result', ok([true])],
    ['success with an error', {data:true,error:{message:'private RPC detail'}}],
    ['success without an error status', {data:true}],
    ['lost response', new Error('private transport detail')],
  ])('fails closed on %s without replay', async (_label, result) => {
    if (result instanceof Error) stage.mockRejectedValueOnce(result)
    else stage.mockResolvedValueOnce(result)
    const response = await POST(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({error:{code:'unavailable',message:'Canvas is temporarily unavailable.'}})
    expect(prepare).toHaveBeenCalledTimes(1)
    expect(attestRpc).toHaveBeenCalledTimes(1)
    expect(verify).toHaveBeenCalledTimes(verifyCalls)
  })
})
