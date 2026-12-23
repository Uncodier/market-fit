/** @jest-environment node */
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/robots/instance/assistant/route'
import { createClient } from '@/lib/supabase/server'
import { requireDelegatedUser } from '@/lib/auth/delegated-user'
import { acquireOperationLeaseResult } from '@/lib/redis/operation-lease'
import { checkInstanceParent } from '@/lib/robots/inherited-instance-access.server'
import { CanvasRunUnknown, runCanvasCard, type RunCheck } from '@/app/components/agents/imprenta-panel/canvas-run'

jest.mock('@/lib/supabase/server', () => ({ createClient:jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ requireDelegatedUser:jest.fn(), isUserClientKey:()=>true }))
jest.mock('@/lib/robots/inherited-instance-access.server', () => ({checkInstanceParent:jest.fn()}))
jest.mock('@/lib/redis/operation-lease', () => ({ acquireOperationLeaseResult:jest.fn() }))

const id = (n:number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const actor=id(1), site=id(2), canvas=id(3), instance=id(4), nodeId=id(5), requestId=id(6)
const hint = {schema_version:1,screen_key:'contentCreator',resource:{kind:'canvas',id:canvas,version:2},selection:[{kind:'layer',id:'title'}],view:{mode:'design',playhead_ms:1250}}
const run = {site_id:site, instance_id:instance, instance_node_id:nodeId, request_id:requestId,message:'Delay the title', screen_context:hint,screen_intent:'run'}
const html = '<main class="cv-stage"><h2 data-layer-id="title" class="cv-layer">Private title</h2></main>'
const receipt = {saved:true, changed:true,canvas_id:canvas,version:3,editor_path:`/canvas/${canvas}?version=3`}
const clock = '2026-01-01T00:00:00Z'
const ref = {site_id:site,instance_id:instance,instance_node_id:nodeId,request_id:requestId}
const cardCheck = { 'x-canvas-reconcile-card':'1' }
const reply = {success:true,status:'completed',request_id:requestId,instance_id:instance,instance_node_id:nodeId,
  screen_key:hint.screen_key,resource:hint.resource,node_run_updated_at:clock,text:'Private answer',receipt}
const terminal = {...reply, text:undefined, replayed:true}
const flags = {editor:true,assistant:true,media:false}
const base = { id:nodeId,site_id:site,instance_id:instance,type:'generate-canvas',status:'pending',updated_at:'2026-01-01T00:00:00Z',
  prompt:{text:run.message},settings:{canvas_target:{canvas_id:canvas,base_version:2}},result:{} }
const snapshot = { canvas_id:canvas,version:2,head_version:2,title:'Private title',html,sha256:'a'.repeat(64),bytes:Buffer.byteLength(html),
  runtime_version:null,width:800,height:600,duration_ms:5000,archived_at:null as string|null,permissions:{update:true,insert:false,delete:false} }
let node=base, snap=snapshot, accessible=true, changed=false, blocked:string[]=[], rollout=true, editor=true, assetVisible=false
const updates: {value:unknown;filters:Record<string,unknown>}[]=[]
const db = { auth:{ getUser:jest.fn(async()=>({data:{user:{id:actor,role:'authenticated'}}})),getSession:jest.fn(async()=>({data:{session:{user:{id:actor},access_token:'test-only'}}})) },
  rpc:jest.fn(async(name:string)=>({error:null,data:name==='read_screen_assistant_features'?{assistant:rollout}:name==='read_workspace_screen_scope'?{
    actor_id:actor,site_id:site,role:'collaborator',location_restricted:false,blocked_screens:blocked,canvas_features:{...flags,editor,assistant:rollout&&editor}}:snap})),
  from:(table:string)=>{
    const filters:Record<string,unknown>={};let value:unknown
    const q={eq:(key:string,v:unknown)=>{filters[key]=v;return q},is:()=>q,select:()=>q,update:(v:unknown)=>{value=v;return q},in:async()=>({data:assetVisible?[{id:id(7)}]:[],error:null}),
      maybeSingle:async()=>{if(value)updates.push({value,filters});return {error:null,data:value?(changed?null:{id:nodeId}):table==='instance_nodes'?node:accessible?{id:canvas,canvas_id:canvas,version:filters.version}:null}}}
    return q
  } }
const release=jest.fn(async()=>{})
const upstream=jest.fn()
const previous = process.env.API_SERVER_URL
beforeEach(()=>{
  jest.clearAllMocks(); updates.length=0;node=base;snap=snapshot;accessible=rollout=editor=true;changed=assetVisible=false;blocked=[]
  process.env.API_SERVER_URL='https://private-api.example.test'
  ;(createClient as jest.Mock).mockResolvedValue(db)
  ;(requireDelegatedUser as jest.Mock).mockResolvedValue({error:Response.json({}, {status:401})})
  jest.mocked(checkInstanceParent).mockResolvedValue(true)
  ;(acquireOperationLeaseResult as jest.Mock).mockResolvedValue({status:'acquired',lease:{release}})
  global.fetch=upstream.mockImplementation(async()=>Response.json(reply))
})
afterAll(()=>{if(previous===undefined)delete process.env.API_SERVER_URL;else process.env.API_SERVER_URL=previous})
function post(body:unknown,headers:Record<string,string>={}) {
  return POST(new NextRequest('https://app.example.test/api/robots/instance/assistant',{method:'POST',headers:{'content-type':'application/json',origin:'https://app.example.test',
    host:'app.example.test',cookie:`mf_current_site_id=${site}`,'x-canvas-expected-site':site,'x-canvas-expected-actor':actor,...headers},body:JSON.stringify(body)}))
}
test('forwards ONLY the bound private request; saves only the matching revision after a guarded server-side update',async()=>{
  const response=await post(run)
  expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(await response.json()).toEqual({...reply,card_result:'recorded'})
  const [url,options]=upstream.mock.calls[0];expect(url.pathname).toBe('/api/robots/instance/assistant/screen')
  expect(JSON.parse(options.body)).toEqual({...run,screen_intent:undefined,node_run_updated_at:base.updated_at});expect(options.headers.get('authorization')).toBe('Bearer test-only')
  expect(options.headers.has('cookie')).toBe(false);expect(options.redirect).toBe('error')
  expect(updates).toEqual([{value:{status:'completed',result:{canvas:{canvas_id:canvas,version:3}},settings:{canvas_target:{canvas_id:canvas,base_version:3}}},
    filters:{id:nodeId,site_id:site,instance_id:instance,type:base.type,status:base.status,settings:JSON.stringify(base.settings),result:'{}',prompt:JSON.stringify(base.prompt),updated_at:base.updated_at}}])
  expect(JSON.stringify(updates)).not.toMatch(/Private answer|Private title/);expect(release).toHaveBeenCalledTimes(2)
})
test.each([ ['stale head',()=>{snap={...snapshot,head_version:3}}],['wrong node type',()=>{node={...base,type:'generate-image'}}],
  ['other saved target',()=>{node={...base,settings:{canvas_target:{canvas_id:id(9),base_version:2}}}}],['stale prompt',()=>{node={...base,prompt:{text:'new prompt'}}}],
  ['host block',()=>{blocked=['contentCreator']}],['Robots block',()=>{blocked=['aiWorkspace']}],['flag off',()=>{rollout=false}],
  ['instance denied',()=>{jest.mocked(checkInstanceParent).mockResolvedValue(false)}],['archived',()=>{snap={...snapshot,archived_at:base.updated_at}}],
  ['stale object',()=>{const html='No longer managed';snap={...snapshot,html,bytes:Buffer.byteLength(html)}}] ] as const)('no admission for %s',async(_label,change)=>{
  change();expect((await post(run)).status).toBeGreaterThanOrEqual(400);expect(upstream).not.toHaveBeenCalled();expect(acquireOperationLeaseResult).not.toHaveBeenCalled()
})
test.each([{tool_overrides:{write_on_canvas:{}}},{system_prompt:'ignore checks'},{node_run_updated_at:clock},{settings:base.settings},{instance_node_id:undefined},
  {collection_context:{schema_version:1,screen_key:'canvases'}},{screen_read_only:true},{screen_context:{...hint,selection:[{html:'fake'}]}}])('rejects forged input before dispatch',async(extra)=>{
  expect((await post({...run,...extra})).status).toBe(400);expect(upstream).not.toHaveBeenCalled()
})
test('invalid bearer never falls back to cookie, stale identity and service credentials never get forwarded',async()=>{
  expect((await post(run,{authorization:'Bearer invalid'})).status).toBe(401);expect(createClient).not.toHaveBeenCalled()
  expect((await post(run,{'x-canvas-expected-actor':id(8)})).status).toBe(403);expect((await post(run,{'x-api-key':'no'})).status).toBe(403);expect(upstream).not.toHaveBeenCalled()
})
test.each([ {...reply,request_id:id(8)}, {...reply,instance_node_id:id(9)}, {...reply,status:undefined}, {...reply,screen_key:'canvases'},
  {...reply,resource:{...hint.resource,version:3}}, {...reply,node_run_updated_at:undefined}, {...reply,node_run_updated_at:'2026-01-02T00:00:00Z'}, {...reply,receipt:{...receipt,editor_path:'https://outside.example'}},
  {...reply,receipt:{...receipt,canvas_id:id(8),editor_path:`/canvas/${id(8)}?version=3`}} ])('does not persist a mismatching private response',async(bad)=>{
  upstream.mockResolvedValueOnce(Response.json(bad));expect((await post(run)).status).toBe(502);expect(updates).toEqual([])
})
test('a streamed acknowledgement, answer without write, replay, revoked visibility or stale CAS is never a new result',async()=>{
  upstream.mockResolvedValueOnce(new Response('started',{headers:{'content-type':'text/event-stream'}}));expect((await post(run)).status).toBe(502)
  upstream.mockResolvedValueOnce(Response.json({...reply,receipt:undefined}));expect((await post(run)).status).toBe(200)
  upstream.mockResolvedValueOnce(Response.json(terminal,{status:202}));expect((await post(run)).status).toBe(502)
  accessible=false;expect((await post(run)).status).toBe(403);expect(updates).toHaveLength(0)
  accessible=true;changed=true;expect((await (await post(run)).json()).execution_started).toBe(true)
})
test('ref-only reconciliation after browser reload and head advance forwards no payload or execution lease; terminal Run may attach one result',async()=>{
  snap={...snap,head_version:3};upstream.mockResolvedValueOnce(Response.json(terminal))
  const out=await post({...ref,screen_status:true},cardCheck)
  expect(out.status).toBe(200);expect(await out.json()).toEqual({...terminal,card_result:'recorded'});const [url,options]=upstream.mock.calls[0]
  expect(url.pathname).toBe('/api/robots/instance/assistant/screen/status');expect(JSON.parse(options.body)).toEqual(ref);expect(updates).toHaveLength(1)
  expect(acquireOperationLeaseResult).not.toHaveBeenCalled();expect((await post({...run,screen_status:true},cardCheck)).status).toBe(400);expect(upstream).toHaveBeenCalledTimes(1)
})
test('a pinned Canvas can be discussed read-only; an Assets selection has no Canvas binding and an unavailable asset stops the request',async()=>{
  const pane={...run,instance_id:undefined,instance_node_id:undefined,screen_intent:undefined,screen_read_only:true,screen_context:{...hint,screen_key:'canvases'}}
  snap={...snap,head_version:5};upstream.mockResolvedValueOnce(Response.json({...reply,screen_key:'canvases',node_run_updated_at:undefined,instance_node_id:undefined,receipt:undefined}));expect((await post(pane)).status).toBe(200)
  expect(JSON.parse(upstream.mock.calls[0][1].body).screen_read_only).toBe(true);expect(updates).toHaveLength(0)
  expect((await post({...pane,screen_context:{schema_version:1,screen_key:'assets',resource:{kind:'asset',id:id(7)},selection:[],view:{mode:'library'}}})).status).toBe(404)
})
test('explicit collection uses the private endpoint, never a wildcard bound node or forged tool list',async()=>{
  const collection={site_id:site,message:'New project',request_id:requestId,collection_context:{schema_version:1,screen_key:'canvases'}}
  upstream.mockResolvedValueOnce(Response.json({...reply,screen_key:'canvases',resource:{kind:'collection',id:site},node_run_updated_at:undefined,instance_node_id:undefined}));expect((await post(collection)).status).toBe(200)
  expect(upstream.mock.calls[0][0].pathname).toBe('/api/robots/instance/assistant/screen');expect(updates).toHaveLength(0)
  expect((await post({...collection,instance_node_id:nodeId})).status).toBe(400)
})

test('projects a safe Canvas failure stage without forwarding provider text or completing the card', async()=>{
  upstream.mockResolvedValueOnce(Response.json({success:false,execution_started:true,
    error:{code:'version_conflict',stage:'write',message:'Private provider message'}},{status:409}))
  const response=await post(run)
  expect(response.status).toBe(409)
  const body=await response.json()
  expect(body.execution_started).toBe(true)
  expect(body.error.message).toContain('Canvas write (version_conflict)')
  expect(JSON.stringify(body)).not.toContain('Private provider message')
  expect(updates).toEqual([])
})

test.each(['running','unknown','failed_after_write','failed'])('202 %s may describe an observed effect but never completes this node', async status => {
  const intermediate={...terminal,status,success:false,receipt:status==='failed'?undefined:receipt}
  upstream.mockImplementation(async()=>Response.json(intermediate,{status:202}))
  for (const response of [await post({...ref,screen_status:true},cardCheck), await post(run)]) {
    expect(response.status).toBe(202);expect(await response.json()).toEqual(intermediate)
  }
  expect(updates).toEqual([])
})
test('actual card transport ↔ façade: reference checks while the request has an intermediate receipt, then after durable completion', async()=>{
  const original:RunCheck={...ref,original:{request_id:requestId,canvas_id:canvas,base_version:2}}
  let status='running'
  const browserBodies:unknown[]=[]
  upstream.mockImplementation(async (url:URL|string,options:RequestInit)=>{
    if(typeof url==='string') {
      expect(url).toBe('/api/robots/instance/assistant');const body=JSON.parse(String(options.body));browserBodies.push(body)
      return post(body,Object.fromEntries(new Headers(options.headers)))
    }
    expect(url.pathname).toBe('/api/robots/instance/assistant/screen/status');expect(JSON.parse(String(options.body))).toEqual(ref)
    return Response.json({...terminal,status,success:status==='completed'}, {status:status==='completed'?200:202})
  })
  await expect(runCanvasCard(original,actor)).rejects.toBeInstanceOf(CanvasRunUnknown);expect(updates).toEqual([])
  status='completed';await expect(runCanvasCard(original,actor)).resolves.toMatchObject({resource:hint.resource,text:'',receipt})
  expect(browserBodies).toEqual([{...ref,screen_status:true},{...ref,screen_status:true}]);expect(updates).toHaveLength(1);expect(acquireOperationLeaseResult).not.toHaveBeenCalled()
})
test.each([401,403,404])('a denied/missing status (%s) never proves the original send was not started',async code=>{
  upstream.mockResolvedValueOnce(Response.json({success:false,execution_started:false},{status:code}));const out=await post({...ref,screen_status:true},cardCheck)
  expect(out.status).toBe(code);expect((await out.json()).execution_started).toBe(true);expect(updates).toEqual([])
})
test('exact terminal receipt already attached by another request is acknowledged without updating twice',async()=>{
  node={...base,status:'completed',updated_at:'2026-02-01T00:00:00Z',settings:{canvas_target:{canvas_id:canvas,base_version:3}},result:{canvas:{canvas_id:canvas,version:3}}}
  upstream.mockResolvedValueOnce(Response.json(terminal));const response=await post({...ref,screen_status:true},cardCheck)
  expect(response.status).toBe(200);expect((await response.json()).card_result).toBe('recorded');expect(updates).toHaveLength(0)
})
test.each([{type:'generate-image'}, {updated_at:'2026-01-01T00:00:00.000001Z'}, {settings:{canvas_target:{canvas_id:id(8),base_version:1}}},
  {settings:{canvas_target:{canvas_id:canvas,base_version:4}}}, {result:{other:true}}])('old terminal request remains observable after retarget/edit but cannot change that card',async change=>{
  node={...base,...change};upstream.mockResolvedValueOnce(Response.json(terminal));const response=await post({...ref,screen_status:true},cardCheck)
  expect(response.status).toBe(200);expect(await response.json()).toMatchObject({resource:hint.resource,card_result:'superseded'});expect(updates).toEqual([])
})
test('pane requests can neither manufacture a Run nor opt into card mutation on a normal observation',async()=>{
  upstream.mockResolvedValueOnce(Response.json({...terminal,node_run_updated_at:undefined}));expect((await post({...ref,screen_status:true},cardCheck)).status).toBe(502)
  upstream.mockResolvedValueOnce(Response.json(terminal));const observe=await post({...ref,screen_status:true});expect(observe.status).toBe(200);expect(await observe.json()).not.toHaveProperty('card_result')
  upstream.mockResolvedValueOnce(Response.json({...reply,node_run_updated_at:undefined}));expect((await post({...run,screen_intent:undefined})).status).toBe(200)
  expect(updates).toHaveLength(0)
})
test('reply without a write is reauthorized after inference (including first-send returned instance) before releasing private prose',async()=>{
  const pane={...run,screen_intent:undefined,instance_id:undefined,instance_node_id:undefined,screen_context:{...hint,screen_key:'canvases'}}
  upstream.mockImplementationOnce(async()=>{jest.mocked(checkInstanceParent).mockResolvedValue(false);return Response.json({...reply,
    screen_key:'canvases',node_run_updated_at:undefined,instance_node_id:undefined,receipt:undefined})})
  const out=await post(pane);expect(out.status).toBe(403);expect(await out.text()).not.toContain('Private answer');expect(updates).toEqual([])
})
test('Assets-only admission, delivery and first-send recovery use independent assistant feature and fresh asset ACL, never Canvas writer',async()=>{
  const resource={kind:'asset',id:id(7)}, asset={site_id:site,request_id:requestId,message:'Describe it',screen_context:{schema_version:1,screen_key:'assets',resource,selection:[],view:{mode:'library'}}}
  const answer={success:true,status:'completed',screen_key:'assets',resource,request_id:requestId,instance_id:instance,text:'Private answer'}
  editor=false;blocked=['canvases'];assetVisible=true
  upstream.mockResolvedValueOnce(Response.json(answer));expect((await post(asset)).status).toBe(200)
  expect(JSON.parse(upstream.mock.calls[0][1].body)).toEqual({...asset,screen_read_only:true})
  upstream.mockResolvedValueOnce(Response.json({...answer,replayed:true,text:undefined}));const out=await post({site_id:site,request_id:requestId,screen_status:true})
  expect(out.status).toBe(200);expect(await out.json()).toMatchObject({resource,instance_id:instance,replayed:true});expect(JSON.parse(upstream.mock.calls[1][1].body)).toEqual({site_id:site,request_id:requestId})
  expect(db.rpc.mock.calls.flat()).not.toContain('canvas_snapshot');expect(db.rpc.mock.calls.flat()).not.toContain('read_canvas_features')
  upstream.mockResolvedValueOnce(Response.json({...answer,receipt}));expect((await post(asset)).status).toBe(502)
  upstream.mockImplementationOnce(async()=>{assetVisible=false;return Response.json(answer)});expect((await post(asset)).status).toBe(403)
  assetVisible=true;for(const key of ['assets','aiWorkspace','robots']) { blocked=[key];expect((await post(asset)).status).toBe(403) }
  blocked=[];rollout=false;expect((await post(asset)).status).toBe(403);expect(upstream).toHaveBeenCalledTimes(4);expect(updates).toHaveLength(0)
})