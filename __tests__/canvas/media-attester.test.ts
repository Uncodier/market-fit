/** @jest-environment node */
import {randomBytes} from 'node:crypto'
import {attestBindings,sourceAttester,sourceAttesterConfigured} from '@/lib/canvas/media/attestation'
jest.mock('server-only',()=>({}),{virtual:true})
const vars=['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY','CANVAS_SOURCE_ATTESTER_JWT','CANVAS_BINDING_ATTESTATION_ENABLED'] as const
const saved=new Map(vars.map(k=>[k,process.env[k]]))
const token=(role:string, exp=Math.floor(Date.now()/1000)+600)=>[randomBytes(8).toString('base64url'),Buffer.from(JSON.stringify({role,exp})).toString('base64url'),randomBytes(32).toString('base64url')].join('.')
beforeEach(()=>jest.clearAllMocks())
test('upload readiness follows local attester configuration and expiry without network access',()=>{
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://project.example.invalid'
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='sb_publishable_test'
  delete process.env.CANVAS_SOURCE_ATTESTER_JWT
  expect(sourceAttesterConfigured()).toBe(false)
  for(const invalid of ['not.a.jwt',token('service_role'),token('canvas_source_attester',1)]) {
    process.env.CANVAS_SOURCE_ATTESTER_JWT=invalid;expect(sourceAttesterConfigured()).toBe(false)
  }
  process.env.CANVAS_SOURCE_ATTESTER_JWT=token('canvas_source_attester');expect(sourceAttesterConfigured()).toBe(true)
  process.env.NEXT_PUBLIC_SUPABASE_URL='http://project.example.invalid';expect(sourceAttesterConfigured()).toBe(false)
  expect(fetch).not.toHaveBeenCalled()
})
afterEach(()=>{jest.restoreAllMocks();for(const k of vars){const v=saved.get(k);if(v===undefined)delete process.env[k];else process.env[k]=v}})
test('binding confirmation never trusts unbounded or non-boolean responses or upload-only enablement',async()=>{
  const send=jest.spyOn(global,'fetch');process.env.NEXT_PUBLIC_SUPABASE_URL='https://project.example.invalid'
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='sb_publishable_'+randomBytes(20).toString('hex')
  process.env.CANVAS_SOURCE_ATTESTER_JWT=token('canvas_source_attester');delete process.env.CANVAS_BINDING_ATTESTATION_ENABLED
  const args={p_actor:crypto.randomUUID(),p_operation_id:crypto.randomUUID(),p_site_id:crypto.randomUUID(),p_input_hash:'a'.repeat(64),p_digest:'b'.repeat(64),p_bindings:[]}
  expect(await attestBindings(args)).toBe(false);expect(send).not.toHaveBeenCalled()
  process.env.CANVAS_BINDING_ATTESTATION_ENABLED='true'
  for(const response of [Response.json('true'),Response.json('x'.repeat(100)),new Response('true')]) {
    send.mockResolvedValueOnce(response);expect(await attestBindings(args)).toBe(false)
  }
})
test('attester can call only its dedicated fixed RPC with a scoped role; missing or privileged keys cannot fall through',async()=>{
  const send=jest.spyOn(global,'fetch').mockImplementation(async()=>new Response('true',{headers:{'content-type':'application/json'}}))
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://project.example.invalid'
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='sb_publishable_'+randomBytes(20).toString('hex')
  delete process.env.CANVAS_SOURCE_ATTESTER_JWT;expect(()=>sourceAttester()).toThrow()
  process.env.CANVAS_SOURCE_ATTESTER_JWT=token('service_role');expect(()=>sourceAttester()).toThrow()
  process.env.CANVAS_SOURCE_ATTESTER_JWT=token('canvas_source_attester');const db=sourceAttester()
  expect((await db.rpc('canvas_media_claim')).error).toBeTruthy();expect((await db.rpc('canvas_attest_bindings')).error).toBeTruthy();expect(send).not.toHaveBeenCalled()
  expect((await db.rpc('canvas_attest_source')).data).toBe(true);expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith('https://project.example.invalid/rest/v1/rpc/canvas_attest_source',expect.objectContaining({redirect:'error',cache:'no-store',method:'POST'}))
})