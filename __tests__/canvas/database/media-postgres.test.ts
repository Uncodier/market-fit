/** @jest-environment node */
import {actorSql,canvasDatabase,create,hidden,ids,uuid,site,command,postgresAvailable} from './fixture'
import {installMediaBase,installMediaGuards} from './media-fixture'

const pg=canvasDatabase(), asset=uuid(742),digest='ac'.repeat(32),key=`${site}/${asset}/${digest}.mp4`
const src=(content:string)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Scene</title></head><body><main class="cv-stage" data-cv-runtime="1" data-width="1920" data-height="1080" data-duration-ms="22000">${content}</main></body></html>`
const layer=`<div class="cv-layer cv-video" data-layer-id="interview" data-in="10000" data-out="18000" data-media-offset-ms="3000" data-asset-id="${asset}"></div>`
const object=uuid(743), sourceArgs=`'${site}','${asset}'`
const generation=`SELECT public.canvas_source_generation(${sourceArgs})`
const attest=(version:string)=>`SELECT public.canvas_attest_source('${ids.owner}',${sourceArgs},'${digest}','video/mp4',120,'${object}','${version}')`
const verify=(version:string)=>`SELECT public.canvas_verify_source(${sourceArgs},'${object}','${version}')`
const library=`SELECT public.canvas_source_library('${site}')`
const verified=()=>pg.db(`SELECT count(*) FROM canvas_private.verified_sources WHERE asset_id='${asset}'`)
const worker=(sql:string)=>pg.call(sql,ids.owner,'canvas_media_worker')
const endorse=(sql:string)=>pg.db(`SET ROLE canvas_source_attester; SET request.jwt.claims='{"role":"canvas_source_attester"}'; ${sql}`)
const ref=(canvas:string,range='NULL,NULL')=>`SELECT public.canvas_media_references('${site}','${canvas}',1,'interview',${range},NULL)`
const pin=(canvas:string)=>`SELECT public.canvas_asset_pin('${site}','${canvas}',1,'${asset}')`
function verifyGeneration(version:string) {
  expect(pg.rpc(generation)).toEqual({id:object,version})
  expect(endorse(attest(version))).toBe('t')
  expect(verified()).toBe('0') // Byte proof alone never publishes a source.
  expect(pg.call(verify(version))).toBe('t')
  expect(verified()).toBe('1')
}
function createWithCopy() {
  const result=pg.rpc(create(103,src(layer+layer.replace('interview','clip2'))))
  expect(result).toMatchObject({saved:true,version:1})
  const id=result.canvas_id as string,copy=pg.rpc(command(104,{action:'clone_version',canvas_id:id,version:1,title:'Copy'}))
  expect(copy).toMatchObject({saved:true,version:1}); expect(copy.canvas_id).not.toBe(id)
  return {id,clone:copy.canvas_id as string}
}
;(postgresAvailable?describe:describe.skip)('Canvas immutable media / fenced work (socket-only PostgreSQL)',()=>{
  beforeEach(()=>{
    pg.start();pg.setup();pg.enable();
    installMediaBase(pg);installMediaGuards(pg)
    pg.db(`INSERT INTO assets VALUES('${asset}','${site}','${ids.owner}','Scene',false,'canvas-sources/${key}','video/mp4',120);
      INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES('canvas-sources','${key}','{"size":120,"mimetype":"video/mp4"}','v1');
      INSERT INTO canvas_private.media_policies(site_id,payer,model,daily_windows,expires_at) VALUES('${site}','platform','example-test',3,now()+interval '1 day')`)
  },30000)
  afterEach(async()=>{try { await pg.closeClients() } finally { pg.stop() }})
  test.each(['archived_at=now()', 'is_delete_marker=true', 'physical delete'])('retires %s, including in-flight byte proofs and cloned pins', transition=>{
    verifyGeneration('v1')
    const {id,clone}=createWithCopy()
    pg.db(`INSERT INTO canvas_private.media_refs(job_id,kind,from_ms,to_ms,width,height,jpeg)
      SELECT id,'frame',5000,5000,1,1,decode('/9j/2Q==','base64') FROM canvas_private.media_jobs WHERE canvas_id='${id}'`)
    expect(pg.rpc(generation)).toEqual({id:object,version:'v1'})
    expect(endorse(attest('v1'))).toBe('t')
    pg.db(transition==='physical delete' ? 'DELETE FROM storage.objects' : `UPDATE storage.objects SET ${transition}`)
    expect(pg.db(`SELECT (SELECT count(*) FROM canvas_private.source_prepares),
      (SELECT count(*) FROM canvas_private.verified_sources),(SELECT count(*) FROM canvas_private.media_refs)`)).toBe('0|0|0')
    expect(pg.call('SELECT name FROM storage.objects')).toBe('');expect(pg.call(generation)).toBe('')
    expect(pg.rpc(library).items).toEqual([])
    for (const canvas of [id,clone]) {expect(pg.rpc(pin(canvas))).toEqual(hidden);expect(pg.rpc(ref(canvas))).toEqual(hidden)}
    pg.db('UPDATE storage.objects SET archived_at=NULL,is_delete_marker=false')
    expect(pg.call(verify('v1'))).toBe('f');expect(pg.rpc(pin(id))).toEqual(hidden)
  })
  test('publishes only a user-prepared generation with a matching byte proof and current owner RLS at finalization',()=>{
    expect(pg.rpc(create(101,src(layer))).error?.code).toBe('asset_unavailable')
    expect(pg.rpc(library).items).toEqual([])
    expect(endorse(attest('v1'))).toBe('f')
    expect(pg.rpc(generation)).toEqual({id:object,version:'v1'})
    expect(pg.call(verify('v1'))).toBe('f') // A user cannot attest its own prepare.
    for(const run of [pg.call,worker]) expect(()=>run(attest('v1'))).toThrow(/42501/)
    for(const run of [endorse,worker]) expect(()=>run(verify('v1'))).toThrow(/42501/)
    expect(pg.rpc(generation)).toEqual({id:object,version:'v1'})
    expect(endorse(attest('unprepared-generation'))).toBe('f')
    expect(endorse(attest('v1'))).toBe('t')
    expect(pg.rpc(library).items).toEqual([]); expect(verified()).toBe('0')
    expect(pg.call(verify('v1'),ids.collaborator)).toBe('f')
    pg.db(`UPDATE storage.objects SET owner_id='${ids.foreign}' WHERE id='${object}'`)
    expect(pg.call('SELECT name FROM storage.objects')).toBe('')
    expect(pg.call(verify('v1'))).toBe('f'); expect(verified()).toBe('0')
    pg.db(`UPDATE storage.objects SET owner_id='${ids.owner}' WHERE id='${object}'`)
    verifyGeneration('v1')
    expect(pg.rpc(library).items.map((a:{id:string})=>a.id)).toEqual([asset])
    expect(pg.rpc(create(102,src(layer)),ids.collaborator)).toEqual({error:{code:'asset_unavailable'}})
    for(const bogus of [src(`<!--${layer}-->`),src(`<div title='${layer}'>text</div>`),src(layer+layer),src(layer.replace('data-in="10000"','data-in="+10000"')),src(layer.replace('cv-video','cv-file cv-video'))])
      expect(pg.rpc(create(200+bogus.length,bogus)).saved).not.toBe(true)
    const {id,clone}=createWithCopy()
    expect(pg.rpc(pin(id))).toEqual({digest,bytes:120,mime:'video/mp4',ext:'mp4'});expect(pg.rpc(pin(id),ids.collaborator)).toEqual(hidden)
    expect(pg.rpc(ref(id))).toMatchObject({status:'queued',items:[]});expect(pg.db('SELECT count(*) FROM canvas_private.media_jobs')).toBe('1')
    expect(worker('SELECT canvas_media_claim() IS NULL')).toBe('t')
    expect(pg.rpc(ref(clone))).toMatchObject({status:'blocked',reason:'admission_unavailable',coverage:[],items:[]})
    expect(pg.db('SELECT count(*) FROM debits')).toBe('0')
  })
  test('expires byte evidence, and a policy added between prepare and publication still denies the original uploader',()=>{
    const expired = `UPDATE canvas_private.source_prepares SET expires_at=now()-interval '1 second'`
    const prepare = () => expect(pg.rpc(generation)).toEqual({id:object,version:'v1'})
    prepare();pg.db(expired);expect(endorse(attest('v1'))).toBe('f')
    prepare();expect(endorse(attest('v1'))).toBe('t');pg.db(expired);expect(pg.call(verify('v1'))).toBe('f')
    prepare();expect(endorse(attest('v1'))).toBe('t')
    pg.db(`CREATE POLICY fixture_asset_revoke ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id<>'${asset}')`)
    expect(pg.call(generation)).toBe(''); expect(pg.call(verify('v1'))).toBe('f'); expect(verified()).toBe('0')
    for (const role of ['anon','authenticated','canvas_source_attester','canvas_media_worker','service_role']) {
      expect(()=>pg.call('SELECT * FROM canvas_private.source_prepares',ids.owner,role)).toThrow(/42501/)
      expect(()=>pg.call('UPDATE canvas_private.source_prepares SET attested=true',ids.owner,role)).toThrow(/42501/)
    }
  })
  test('concurrent retirement waits for publication, then removes the exact generation',async()=>{
    expect(pg.rpc(generation)).toEqual({id:object,version:'v1'});expect(endorse(attest('v1'))).toBe('t')
    const [publisher,storage]=await Promise.all([pg.open(),pg.open()])
    expect(await publisher.execute(actorSql(`BEGIN; ${verify('v1')}`))).toBe('t')
    const retire=storage.execute(`UPDATE storage.objects SET archived_at=now() WHERE id='${object}'`)
    await pg.waitOn(storage.pid,publisher.pid,'row');await publisher.execute('COMMIT');await retire
    expect(verified()).toBe('0');expect(pg.call(generation)).toBe('')
  })
  test('a finalizer waiting behind an archive cannot publish from its earlier proof',async()=>{
    expect(pg.rpc(generation)).toEqual({id:object,version:'v1'});expect(endorse(attest('v1'))).toBe('t')
    const [publisher,storage]=await Promise.all([pg.open(),pg.open()])
    await storage.execute(`BEGIN; UPDATE storage.objects SET archived_at=now() WHERE id='${object}'`)
    const publish=publisher.execute(actorSql(verify('v1')))
    await pg.waitOn(publisher.pid,storage.pid,'row');await storage.execute('COMMIT')
    expect(await publish).toBe('f');expect(verified()).toBe('0')
  })
  test('the same object is not an attestation for a new catalog or Storage owner',()=>{
    verifyGeneration('v1')
    pg.db(`UPDATE assets SET user_id='${ids.collaborator}'; UPDATE storage.objects SET owner_id='${ids.collaborator}'`)
    expect(pg.rpc(generation,ids.collaborator)).toEqual({id:object,version:'v1'})
    expect(pg.rpc(library,ids.collaborator).items).toEqual([])
    expect(endorse(attest('v1'))).toBe('f') // Original actor cannot certify another actor's slot.
    expect(pg.rpc(create(111,src(layer)),ids.collaborator)).toEqual({error:{code:'asset_unavailable'}})
  })
  test('projects historical frames only inside the trim and retires a seeded uncertain window without a retry',()=>{
    verifyGeneration('v1')
    const {id,clone}=createWithCopy(),inside=uuid(744),outside=uuid(745)
    const job=pg.db(`SELECT id FROM canvas_private.media_jobs WHERE canvas_id='${id}' AND version=1`)
    // Simulate retained data and an expired lease; no decoder or paid RPC created these rows.
    pg.db(`UPDATE canvas_private.media_jobs SET status='processing',lease='${uuid(746)}',expires=now()-interval '1 second',
        duration=40000,has_audio=true,has_video=true,frames_ok=true WHERE id='${job}';
      INSERT INTO canvas_private.media_refs(id,job_id,kind,from_ms,to_ms,width,height,jpeg) VALUES
        ('${inside}','${job}','frame',5000,5000,1,1,decode('/9j/2Q==','base64')),
        ('${outside}','${job}','frame',14000,14000,1,1,decode('/9j/2Q==','base64'));
      INSERT INTO canvas_private.media_windows(job_id,from_ms,to_ms,status) VALUES
        ('${job}',0,30000,'complete'),('${job}',30000,40000,'dispatching')`)
    expect(worker('SELECT canvas_media_claim() IS NULL')).toBe('t')
    expect(pg.db(`SELECT status FROM canvas_private.media_windows WHERE job_id='${job}' ORDER BY from_ms`)).toBe('complete\nunknown')
    const page=pg.rpc(ref(id)); expect(page).toMatchObject({status:'partial',reason:'unknown_outcome',
      coverage:[{from_ms:10000,to_ms:18000}],items:[{id:inside,kind:'frame',timeline_from_ms:12000,source_from_ms:5000}]})
    expect(pg.rpc(ref(id,'12001,18000')).items).toEqual([])
    const pixel=(frame:string)=>`SELECT canvas_media_frame('${site}','${clone}',1,'interview','${frame}')`
    expect(pg.rpc(pixel(inside)).jpeg).toBe('/9j/2Q=='); expect(pg.rpc(pixel(inside),ids.collaborator)).toEqual(hidden)
    expect(pg.rpc(pixel(outside))).toEqual(hidden)

    pg.db(`UPDATE canvas_private.media_policies SET model='other-test',payer='customer',connection_id='${uuid(812)}',credential_version=1,policy_version=1;
      INSERT INTO openrouter_customer_connections VALUES('${uuid(812)}','${site}','connected',true,1,1)`)
    const other=pg.rpc(create(105,src(layer))).canvas_id
    const second=pg.db(`SELECT id FROM canvas_private.media_jobs WHERE canvas_id='${other}' AND status='queued'`)
    expect(second).not.toBe(''); expect(second).not.toBe(job)
    // Exercise the overlap trigger as fixture owner, not as a dispatched worker.
    expect(()=>pg.db(`INSERT INTO canvas_private.media_windows(job_id,from_ms,to_ms,status) VALUES ('${second}',30000,40000,'dispatching')`))
      .toThrow(/CV003:.*previous_outcome_unknown/)
    expect(worker('SELECT canvas_media_claim() IS NULL')).toBe('t')
    expect(pg.rpc(ref(other))).toMatchObject({status:'blocked',reason:'admission_unavailable',coverage:[],items:[]})
    expect(pg.db(`SELECT (SELECT count(*) FROM debits),(SELECT count(*) FROM canvas_private.media_spend),
      (SELECT count(*) FROM canvas_private.media_windows WHERE job_id='${second}')`)).toBe('0|0|0')
  })
  test('same-key object replacement, rollout revocation and source erasure close reads including cloned and historical pins',()=>{
    verifyGeneration('v1')
    const {id,clone}=createWithCopy()
    pg.db(`INSERT INTO canvas_private.media_refs(job_id,kind,from_ms,to_ms,width,height,jpeg)
      SELECT id,'frame',5000,5000,1,1,decode('/9j/2Q==','base64') FROM canvas_private.media_jobs WHERE canvas_id='${id}'`)
    expect(pg.rpc(ref(clone)).items).toHaveLength(1)
    pg.db(`UPDATE canvas_site_features SET media_enabled=false`);expect(pg.rpc(ref(clone))).toEqual(hidden);expect(pg.rpc(pin(id)).digest).toBe(digest)
    pg.enable();pg.db(`UPDATE storage.objects SET version='new-generation' WHERE id='${object}'`)
    expect(pg.rpc(pin(id))).toEqual(hidden);expect(pg.rpc(ref(id))).toEqual(hidden)
    expect(verified()).toBe('0'); expect(pg.db(`SELECT count(*) FROM canvas_private.media_refs`)).toBe('0')
    expect(endorse(attest('v1'))).toBe('f');expect(pg.call(verify('v1'))).toBe('f')
    expect(endorse(attest('new-generation'))).toBe('f') // No prepare for the replacement yet.
    verifyGeneration('new-generation')
    for(const canvas of [id,clone]) { expect(pg.rpc(pin(canvas))).toEqual(hidden); expect(pg.rpc(ref(canvas))).toEqual(hidden) }
    const current=pg.rpc(create(107,src(layer))).canvas_id
    expect(pg.rpc(pin(current))).toEqual({digest,bytes:120,mime:'video/mp4',ext:'mp4'})
    pg.db(`DELETE FROM assets WHERE id='${asset}'`)
    expect(verified()).toBe('0'); expect(pg.rpc(pin(current))).toEqual(hidden); expect(pg.rpc(ref(current))).toEqual(hidden)
  })
})