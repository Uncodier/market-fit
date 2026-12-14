/** @jest-environment node */
import { randomBytes } from 'node:crypto'
import { POST as create } from '@/app/api/canvases/route'
import { POST as write } from '@/app/api/canvases/[canvasId]/commands/route'
import { createClient } from '@/lib/supabase/server'
import type { BindingAttestation } from '@/lib/canvas/media/binding-challenge'
import { attestSql, asRole, attester, effects, json, useBindingPg } from './binding-fixture'
import { assets, clip, editorScene, hash, sceneBindings, stage } from './binding-scene'
import { ids, literal, postgresAvailable, site, snapshot, uuid } from './fixture'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
const origin = 'https://workspace.example.invalid'
const publishable = () => 'sb_publishable_' + randomBytes(12).toString('hex')
const request = (body: object, key: number) => new Request(origin+'/api/canvases', { method:'POST', body:JSON.stringify(body),
  headers:{ origin, host:new URL(origin).host, cookie:`mf_current_site_id=${site}`, 'content-type':'application/json', 'idempotency-key':uuid(key) } })
const context = (id:string) => ({params:Promise.resolve({canvasId:id})})

// Real route, parser, attester adapter and SQL. Replace only the user session
// and PostgREST HTTP transport with the equivalent local, role-scoped calls.
;(postgresAvailable ? describe : describe.skip)('browser binding adapter / socket-only PostgreSQL', () => {
  const pg = useBindingPg(), savedEnv = process.env
  const proofs: BindingAttestation[] = []
  beforeEach(() => {
    process.env = {...savedEnv, CANVAS_BINDING_ATTESTATION_ENABLED:'true', NEXT_PUBLIC_SUPABASE_URL:origin,
      NEXT_PUBLIC_SUPABASE_ANON_KEY:publishable(), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:publishable(),
      CANVAS_SOURCE_ATTESTER_JWT: [randomBytes(8).toString('base64url'), Buffer.from(JSON.stringify({role:attester,exp:Math.ceil(Date.now()/1000)+60})).toString('base64url'), randomBytes(32).toString('base64url')].join('.')}
    proofs.length = 0
    jest.mocked(createClient).mockResolvedValue({ auth:{getUser:async()=>({data:{user:{role:'authenticated',id:ids.owner}}})},
      rpc:async(name:string,a:{p_site_id:string;p_operation_id:string;p_command:object})=>{
        const s = `${literal(a.p_site_id)}::uuid`
        if (name === 'read_canvas_features') return {data:pg.rpc(`SELECT read_canvas_features(${s})`)}
        if (name !== 'canvas_command') throw Error('Unexpected user RPC')
        return {data:pg.rpc(`SELECT canvas_command(${s},${literal(a.p_operation_id)}::uuid,${json(a.p_command)})`)}
      } } as never)
    jest.spyOn(global,'fetch').mockImplementation(async(url, init)=>{
      if (String(url)!==origin+'/rest/v1/rpc/canvas_attest_bindings' || init?.method!=='POST' || init.redirect!=='error' ||
          new Headers(init.headers).get('authorization')!=='Bearer '+process.env.CANVAS_SOURCE_ATTESTER_JWT) throw Error('Unexpected privileged transport')
      const p:BindingAttestation = JSON.parse(String(init.body)); proofs.push(p)
      // Echo only the handler's arguments; do not insert a verdict on its behalf.
      const key = Number(p.p_operation_id.slice(-12))
      if (p.p_operation_id!==uuid(key)) throw Error('Wrong operation')
      const result = asRole(pg,attester,attestSql(key,{html:'',sha256:p.p_digest,input_hash:p.p_input_hash},p.p_bindings,p.p_actor,p.p_site_id))
      return Response.json(result==='t')
    })
  })
  afterEach(()=>{process.env=savedEnv; jest.restoreAllMocks()})

  it('never trusts browser metadata or exposes private challenge contents on failure', async()=>{
    const html='<div data-font-asset-id="bad">private fixture text</div>', body={title:'Example',html}
    expect((await create(request({...body,p_bindings:[]},620))).status).toBe(400)
    const bad=await create(request(body,621)); expect(bad.status).toBe(422)
    expect(await bad.json()).toEqual({error:{code:'invalid_binding',message:expect.stringContaining('marked layers')}})
    expect(proofs[0].p_bindings).toBeNull(); expect(JSON.stringify(proofs[0])).not.toContain('private fixture text')
    delete process.env.CANVAS_BINDING_ATTESTATION_ENABLED
    expect((await create(request(body,621))).status).toBe(422) // journaled denial, no attester required
    const good={title:'Talk',html:stage(clip)}, noProof=await create(request(good,622))
    expect(noProof.status).toBe(503); expect(await noProof.text()).not.toContain('binding_required')
    expect(proofs).toHaveLength(1); expect(effects(pg)).toMatchObject({ops:1,canvases:0,pins:0,jobs:0,debits:0})
    process.env.CANVAS_BINDING_ATTESTATION_ENABLED='true'
    expect((await create(request(good,622))).status).toBe(201);expect(proofs).toHaveLength(2)
  })

  it('creates, patches, replays and replaces exact mixed HTML through the actual route', async()=>{
    const html=editorScene(), body={title:'Source 🎞',html}, res=await create(request(body,610))
    expect(res.status).toBe(201);const saved=await res.json(), id=saved.canvas_id
    expect(proofs[0]).toEqual({p_actor:ids.owner,p_site_id:site,p_operation_id:uuid(610),p_digest:hash(html),p_input_hash:expect.stringMatching(/^[a-f0-9]{64}$/),p_bindings:sceneBindings})
    const patched=html.replace('>Opening 🎬</h1>','>🍃</h1>'), patch={action:'patch',expected_version:1,
      changes:[{old_text:'>Opening 🎬</h1>',new_text:'>Interim</h1>'},{old_text:'>Interim</h1>',new_text:'>🍃</h1>'}]}
    const edit=await write(request(patch,611),context(id)); expect(edit.status).toBe(200)
    expect(proofs[1].p_digest).toBe(hash(patched));expect(pg.rpc(snapshot(id,2)).html).toBe(patched)
    delete process.env.CANVAS_BINDING_ATTESTATION_ENABLED
    expect(await (await create(request(body,610))).json()).toEqual(saved)
    expect(await (await write(request(patch,611),context(id))).json()).toEqual(await edit.json());expect(proofs).toHaveLength(2)
    process.env.CANVAS_BINDING_ATTESTATION_ENABLED='true'
    const replacement=stage(clip);const newer=await write(request({action:'replace',expected_version:2,html:replacement},612),context(id))
    expect(newer.status).toBe(200); expect(pg.rpc(snapshot(id,3)).html).toBe(replacement)
    expect(proofs[2].p_bindings).toEqual(sceneBindings.filter(b=>b.id===assets.video.id));expect(effects(pg)).toMatchObject({ops:3,versions:3,jobs:2,debits:0})
  })
})
