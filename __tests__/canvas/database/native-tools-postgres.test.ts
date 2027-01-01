/** @jest-environment node */
import { randomBytes } from 'node:crypto'
import { existsSync,readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { migration } from '../../security/isolated-postgres'
import { actorSql, command, deployed, ids, literal, postgresAvailable, site, uuid } from './fixture'
import { asRole, attest, prepare, refs, json, useBindingPg } from './binding-fixture'
import { deriveCanvasBindings } from '@/lib/canvas/binding-manifest'
import { assets, clip, hash, stage } from './binding-scene'
import { captureSql } from '../../chat/messages-lock-postgres-sessions'

const file='20261216010000_native_canvas_tools.sql',mirror=resolve('../API/supabase/migrations',file)
const writeCalls='20261231233000_native_canvas_write_calls.sql'
const commonTools='20261226041000_assistant_ownership_and_evidence.sql'
const resourceAudio='20261226040000_assistant_resource_audio.sql'
const speechDefault='20261221050000_canvas_transcription_default.sql'
for (const repo of ['API','makinari-db-scheme']) {
  const writeCopy=resolve('..',repo,'supabase/migrations',writeCalls)
  if(existsSync(writeCopy)) it(`matches the ${repo} per-call writer`,()=>{
    expect(migration(writeCalls)).toBe(readFileSync(writeCopy,'utf8'))
  })
  const commonCopy=resolve('..',repo,'supabase/migrations',commonTools)
  if(existsSync(commonCopy)) it(`matches the ${repo} ownership and evidence migration`,()=>{
    expect(migration(commonTools)).toBe(readFileSync(commonCopy,'utf8'))
  })
  const audioCopy=resolve('..',repo,'supabase/migrations',resourceAudio)
  if(existsSync(audioCopy)) it(`matches the ${repo} shared billing migration`,()=>{
    expect(migration(resourceAudio)).toBe(readFileSync(audioCopy,'utf8'))
  })
  const copy=resolve('..',repo,'supabase/migrations',speechDefault)
  if(existsSync(copy)) it(`matches the ${repo} interactive transcription migration`,()=>{
    expect(migration(speechDefault)).toBe(readFileSync(copy,'utf8'))
  })
}
if(existsSync(mirror)) it('matches the pending API migration byte for byte',()=>{
  expect(migration(file)).toBe(readFileSync(mirror,'utf8'))
})

// Private Unix-socket PG fixture: no Supabase project, HTTP, provider or real JWT.
;(postgresAvailable ? describe : describe.skip)('live Ask Canvas RPC', () => {
  const pg=useBindingPg(), instance=uuid(900),action=uuid(901),proof=randomBytes(32).toString('hex')
  const common=`'${site}','${instance}','${action}','${proof}'`
  const inspect=`SELECT public.inspect_native_canvas(${common})`
  const write=(c:object,title?:string)=>`SELECT public.write_native_canvas(${common},${json(c)},${title?literal(title):'NULL'},'{}')`
  const withClaims=(sql:string,id=ids.owner)=>`SET request.jwt.claims='${JSON.stringify({role:'authenticated',sub:id,is_anonymous:false})}';${sql}`
  const user=(sql:string,id=ids.owner)=>pg.call(withClaims(sql,id),id)
  const rpc=(sql:string)=>JSON.parse(user(sql))
  const details={status:'running',execution_mode:'direct',prompt_source:'assistant_route',lead_bulk_user_session:true,
    native_canvas_owner_hash:hash(proof),assistant_recovery:{inFlight:true,respawnCount:0,execution:{callerSource:'interactive',catalogUserSession:true,executionMode:'direct'}}}
  // Equal timestamps exercise the actual (created_at,id) watermark tiebreak.
  const insertAction=(id:string,meta:object={},trusted=true,kind='user_action')=>`INSERT INTO instance_logs
    (id,site_id,instance_id,user_id,log_type,trusted_user_action,details,created_at) VALUES
    ('${id}','${site}','${instance}','${ids.owner}',${literal(kind)},${trusted},${json(meta)},'2026-01-01 00:00:00Z')`
  const newer=uuid(902), supersede=insertAction(newer)
  const head='connector_result_private.record_turn_heads'
  const headFn='screen_turn_private.require_native_head(uuid,uuid,timestamptz,boolean)'
  const create=write({action:'create',title:'Deck',html:'Presentation'})
  const savedRows=()=>pg.db(`SELECT (SELECT count(*) FROM canvas_versions),(SELECT count(*) FROM canvas_operations)`)
  it('journals independent writes, not retries, on one live action',()=>{
    pg.db(migration(writeCalls))
    const call=(key:string,command:object)=>`SELECT public.write_native_canvas(${common},${json(command)},NULL,'{}',${literal(key)})`
    const initial={action:'create',title:'Deck',html:'First'}
    const first=call(hash('first'),initial)
    const saved=rpc(first)
    expect(saved).toMatchObject({version:1,changed:true})
    expect(rpc(first)).toEqual(saved)
    expect(rpc(call(hash('first'),{...initial,title:'Different'}))).toEqual({error:{code:'operation_mismatch'}})
    const edit={action:'replace',canvas_id:saved.canvas_id,expected_version:1,html:'Revised'}
    expect(rpc(call(hash('edit'),edit))).toMatchObject({version:2,changed:true})
    expect(rpc(call(hash('stale'),edit))).toMatchObject({error:{code:'version_conflict'}})
    expect(rpc(call(hash('distinct'),initial)).canvas_id).not.toBe(saved.canvas_id)
    expect(rpc(first)).toEqual(saved)
    expect(savedRows().split('|')[0]).toBe('3')
    expect(()=>rpc(call('invalid',initial))).toThrow()
    expect(()=>rpc(first.replace(proof,hash('wrong')))).toThrow()
    pg.db(supersede)
    expect(()=>rpc(first)).toThrow()
  })
  beforeEach(()=>{
    pg.db(migration('20261211021000_canvas_editor_general_availability.sql'))
    // The binding fixture has only the older minimal log shape. Install the
    // deployed marker guard, not a mock of the new SQL authorization function.
    pg.db(`ALTER TABLE instance_logs ADD id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ADD user_id uuid, ADD message text NOT NULL DEFAULT '', ADD created_at timestamptz DEFAULT now();
      GRANT SELECT,INSERT,UPDATE ON instance_logs TO authenticated;GRANT SELECT,UPDATE ON remote_instances TO authenticated;
      DROP POLICY fixture_instances ON remote_instances;
      CREATE POLICY fixture_instances ON remote_instances TO authenticated USING (true) WITH CHECK (true);`)
    const guard=deployed(readFileSync(resolve(__dirname,'lead-bulk-guard.fixture.sql'),'utf8'),'CREATE FUNCTION public.guard_assistant_lead_bulk_session()')
    const upstream=resolve('../API/supabase/migrations/20261120233000_assistant_lead_bulk_operations.sql')
    if(existsSync(upstream))expect(guard).toBe(deployed(readFileSync(upstream,'utf8'),'CREATE FUNCTION public.guard_assistant_lead_bulk_session()'))
    pg.db(guard)
    pg.db(`REVOKE ALL ON FUNCTION public.guard_assistant_lead_bulk_session() FROM PUBLIC,anon,authenticated;
      CREATE TRIGGER assistant_lead_bulk_session_guard BEFORE INSERT OR UPDATE ON instance_logs FOR EACH ROW EXECUTE FUNCTION public.guard_assistant_lead_bulk_session();
      CREATE ROLE connector_result_reader NOLOGIN INHERIT; GRANT authenticated TO connector_result_reader;
      CREATE SCHEMA connector_result_private;
      REVOKE ALL ON SCHEMA connector_result_private FROM PUBLIC,anon,authenticated,service_role;
      GRANT USAGE ON SCHEMA connector_result_private TO connector_result_reader;`)
    const ddl=readFileSync(resolve(__dirname,'record-turn-head.fixture.sql'),'utf8')
    const source=resolve('../API/supabase/migrations/20261126020000_ask_linked_records.sql')
    if(existsSync(source))expect(readFileSync(source,'utf8')).toContain(ddl.slice(ddl.indexOf('CREATE TABLE')).trimEnd())
    pg.db(ddl)
    pg.db('REVOKE ALL ON FUNCTION connector_result_private.advance_record_turn() FROM PUBLIC,anon,authenticated,service_role,connector_result_reader')
    pg.db(migration(file))
    // A normally authorized parent can belong to someone else.
    pg.db(`INSERT INTO remote_instances(id,site_id,user_id,created_by)VALUES('${instance}','${site}','${ids.admin}','${ids.admin}');
      ${insertAction(action,details)};`)
  })
  function liveSpeech() {
    for (const name of ['20261211023000_screen_scope_private_license_check','20261214220000_canvas_workspace_videos',
      '20261215004000_canvas_source_confirmation_lookup','20261219020000_canvas_assistant_default','20261219020100_canvas_live_transcription']) pg.db(migration(name+'.sql'))
    pg.db(migration(speechDefault))
    const video=assets.video
    const html=stage(`<div class="cv-layer cv-video" data-layer-id="take" data-workspace-video="${video.id}:${video.digest}"></div>`)
    const {canvas_id}=rpc(command(975,{action:'create',title:'Take',html}))
    const [source]=rpc(`SELECT public.canvas_workspace_videos('${site}',ARRAY['${video.id}']::uuid[])`)
    expect(source).toMatchObject({id:video.id})
    return `SELECT public.begin_native_canvas_speech(${common},'${canvas_id}',1,${json(source)},'fixture-model',5000)`
  }
  it('allows eligible Canvas Ask without a settings row, not media, Assets, foreign actors or explicit denials',()=>{
    pg.db(migration('20261219020000_canvas_assistant_default.sql'))
    pg.db('DELETE FROM public.canvas_site_features')
    expect(rpc(inspect)).toMatchObject({media:false})
    expect(rpc(create)).toMatchObject({saved:true})
    expect(rpc(`SELECT public.read_screen_assistant_features('${site}')`)).toEqual({assistant:false})
    expect(user(`SELECT public.read_canvas_features('${site}')->>'assistant'`,ids.foreign)).toBe('false')
    pg.db(`INSERT INTO public.canvas_site_features(site_id) VALUES('${site}')`)
    expect(()=>rpc(inspect)).toThrow(/42501/);expect(()=>rpc(create)).toThrow(/42501/)
  })
  it('protects the common proof, preserves prior actions and separates existing evidence from new jobs',()=>{
    liveSpeech()
    const html=stage(clip), input={action:'create',title:'Evidence',html}, sql=command(520,input)
    attest(pg,520,prepare(pg,sql,html,input))
    const id=pg.rpc(sql).canvas_id
    const job=pg.db(`SELECT id FROM canvas_private.media_jobs WHERE canvas_id='${id}'`)
    expect(job).not.toBe('')
    pg.db(migration('20261222220000_canvas_card_speech.sql'))
    pg.db(migration(resourceAudio));pg.db(migration(commonTools))
    expect(rpc(inspect)).toMatchObject({assets:true})
    pg.db(`UPDATE instance_logs SET details=(details-'native_canvas_owner_hash')||jsonb_build_object('assistant_owner_hash','${hash(proof)}') WHERE id='${action}';
      UPDATE canvas_site_features SET media_enabled=false,assistant_enabled=false`)
    expect(rpc(inspect)).toMatchObject({assets:true,media:false})
    for(const key of ['assistant_owner_hash','native_canvas_owner_hash','tool_retry_fingerprint','canvas_retry_fingerprint']) {
      expect(()=>user(`UPDATE instance_logs SET details=details||jsonb_build_object('${key}','forged') WHERE id='${action}'`)).toThrow(/42501/)
    }
    expect(rpc(refs(id,1,'talk'))).toMatchObject({status:'queued'})
    expect(JSON.parse(user(refs(id,1,'talk'),ids.foreign))).toMatchObject({error:{code:'not_found'}})
    expect(pg.db(`CREATE FUNCTION pg_temp.can_run() RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
      SELECT canvas_private.job_allowed(j) FROM canvas_private.media_jobs j WHERE j.id='${job}' $$;
      SET ROLE authenticated; ${withClaims('SELECT pg_temp.can_run()')}`)).toBe('f')
    pg.db(`CREATE POLICY deny_fixture_video ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING(id<>'${assets.video.id}')`)
    expect(rpc(refs(id,1,'talk'))).toMatchObject({error:{code:'not_found'}})
  })
  it('uses RLS and Team Access without a media policy, per-tool opt-in or SQL debit',()=>{
    const legacy=liveSpeech()
    pg.db(migration('20261222220000_canvas_card_speech.sql'))
    pg.db(migration(resourceAudio))
    pg.db('DELETE FROM canvas_private.media_policies; UPDATE canvas_site_features SET assistant_enabled=false,media_enabled=false')
    const claim=legacy.replace('begin_native_canvas_speech','claim_native_canvas_audio').replace("'fixture-model',5000",'54000')
    expect(rpc(inspect)).toMatchObject({assets:true,media:false,transcription:true})
    expect(()=>rpc(legacy)).toThrow(/42501/)
    expect(()=>user(claim,ids.foreign)).toThrow()
    expect(()=>rpc(claim.replace(proof,hash('wrong')))).toThrow()
    expect(()=>rpc(claim.replace(assets.video.generation,'stale'))).toThrow()
    expect(()=>rpc(claim.replace('54000)','120001)'))).toThrow()
    expect(rpc(claim)).toMatchObject({claimed:true,operation_id:expect.any(String)})
    expect(rpc(claim)).toEqual({error:{code:'transcription_unconfirmed'}})
    expect(pg.db('SELECT count(*) FROM debits')).toBe('0')
    expect(pg.db('SELECT count(*) FROM canvas_private.media_jobs')).toBe('0')
    expect(()=>user(`SELECT canvas_private.claim_audio_once('${site}','${action}',1)`)).toThrow()
  })
  it('allows only one concurrent speech claim and never bills in the database',async()=>{
    const claim=liveSpeech().replace('begin_native_canvas_speech','claim_native_canvas_audio').replace("'fixture-model',5000",'54000')
    pg.db(migration('20261222220000_canvas_card_speech.sql'))
    pg.db(migration(resourceAudio));pg.db(migration(commonTools))
    pg.db(`UPDATE instance_logs SET details=(details-'native_canvas_owner_hash')||jsonb_build_object('assistant_owner_hash','${hash(proof)}') WHERE id='${action}'`)
    const [one,two]=await Promise.all([pg.open(),pg.open()])
    const results=await Promise.all([one,two].map(async client=>JSON.parse(await client.execute(actorSql(withClaims(claim))))))
    expect(results).toEqual(expect.arrayContaining([{claimed:true,operation_id:expect.any(String)},{error:{code:'transcription_unconfirmed'}}]))
    expect(pg.db('SELECT count(*) FROM canvas_private.live_speech_dispatches')).toBe('1')
    expect(pg.db('SELECT count(*) FROM debits')).toBe('0')
  })
  it('uses the current card and user session without a dedicated speech issuer',()=>{
    liveSpeech()
    pg.db(migration('20261222220000_canvas_card_speech.sql'))
    pg.db(migration(resourceAudio))
    pg.db('DELETE FROM canvas_private.media_policies; DELETE FROM public.canvas_site_features')
    const node=uuid(995),request=uuid(996),video=assets.video
    const canvas=pg.db("SELECT id FROM canvases WHERE title='Take'")
    const [source]=rpc(`SELECT public.canvas_workspace_videos('${site}',ARRAY['${video.id}']::uuid[])`)
    pg.db(`GRANT SELECT,UPDATE ON instance_nodes TO authenticated;
      INSERT INTO instance_nodes VALUES('${node}','${site}','${instance}','generate-canvas',
      ${json({canvas_target:{canvas_id:canvas,base_version:1}})},now())`)
    expect(rpc(`SELECT public.admit_screen_turn('${site}','${instance}','${node}','${request}','contentCreator','${canvas}',1,false,
      '${hash('card')}','${hash(proof)}','{}',NULL,NULL)`)).toMatchObject({replayed:false})
    const claim=`SELECT public.claim_screen_canvas_audio('${site}','${request}','${proof}','${canvas}',1,${json(source)},5000)`
    expect(()=>user(claim.replace(proof,hash('wrong')))).toThrow()
    expect(()=>user(claim,ids.foreign)).toThrow()
    expect(rpc(claim)).toMatchObject({claimed:true})
    expect(rpc(claim)).toEqual({error:{code:'transcription_unconfirmed'}})
    pg.db(`UPDATE instance_nodes SET settings='{}' WHERE id='${node}'`)
    expect(()=>user(claim)).toThrow()
    expect(pg.db('SELECT count(*) FROM debits')).toBe('0')
  })
  it('requires a separate single-use API permit and the current card before charging',()=>{
    liveSpeech()
    const file='20261222220000_canvas_card_speech.sql'
    expect(migration(file)).toBe(readFileSync(resolve('../API/supabase/migrations',file),'utf8'))
    pg.db(migration(file))
    const node=uuid(995),request=uuid(996),grant=uuid(997),video=assets.video
    const canvas=pg.db("SELECT id FROM canvases WHERE title='Take'")
    const [source]=rpc(`SELECT public.canvas_workspace_videos('${site}',ARRAY['${video.id}']::uuid[])`)
    pg.db(`GRANT SELECT,UPDATE ON instance_nodes TO authenticated;
      INSERT INTO instance_nodes VALUES('${node}','${site}','${instance}','generate-canvas',
      ${json({canvas_target:{canvas_id:canvas,base_version:1}})},now())`)
    expect(rpc(`SELECT public.admit_screen_turn('${site}','${instance}','${node}','${request}','contentCreator','${canvas}',1,false,
      '${hash('card')}','${hash(proof)}','{}',NULL,NULL)`)).toMatchObject({replayed:false})
    const permit=`SELECT public.authorize_canvas_card_speech('${site}','${ids.owner}','${request}','${hash(grant)}')`
    const debit=`SELECT public.begin_screen_canvas_speech('${site}','${request}','${proof}','${grant}','${canvas}',1,${json(source)},'fixture-model',5000)`
    expect(()=>user(permit)).toThrow()
    expect(()=>user(debit)).toThrow()
    expect(asRole(pg,'canvas_speech_issuer',permit)).toBe('t')
    expect(asRole(pg,'canvas_speech_issuer',permit)).toBe('f')
    expect(()=>user(debit.replace(grant,uuid(998)))).toThrow()
    expect(()=>user(debit.replace(proof,hash('wrong')))).toThrow()
    expect(()=>user(debit,ids.foreign)).toThrow()
    expect(pg.db('SELECT count(*) FROM debits')).toBe('0')
    expect(rpc(debit)).toMatchObject({dispatch:true})
    expect(rpc(debit)).toEqual({error:{code:'transcription_unconfirmed'}})
    pg.db(`UPDATE instance_nodes SET settings='{}' WHERE id='${node}'`)
    expect(()=>user(debit)).toThrow()
    expect(pg.db('SELECT sum(amount),count(*) FROM debits')).toBe('0.1|1')
  })
  it('charges only one live action, with the current actor, private object, policy and budget',()=>{
    const start=liveSpeech()
    expect(()=>user(start,ids.foreign)).toThrow()
    expect(()=>rpc(start.replace(proof,hash('wrong')))).toThrow()
    expect(()=>rpc(start.replace(assets.video.generation,'stale'))).toThrow()
    expect(rpc(start.replace('fixture-model','other'))).toEqual({error:{code:'transcription_disabled'}})
    pg.db('UPDATE public.canvas_site_features SET media_enabled=false')
    expect(()=>rpc(start)).toThrow()
    pg.db('UPDATE public.canvas_site_features SET media_enabled=true')
    expect(pg.db('SELECT count(*) FROM debits')).toBe('0')
    expect(rpc(start)).toMatchObject({dispatch:true,operation_id:expect.any(String)})
    expect(rpc(start)).toEqual({error:{code:'transcription_unconfirmed'}})
    expect(pg.db('SELECT sum(amount),count(*) FROM debits')).toBe('0.1|1')
    expect(pg.db('SELECT windows FROM canvas_private.media_spend')).toBe('1')
    expect(()=>user(`SELECT canvas_private.charge_live_speech('${site}','${action}','fixture-model',1)`)).toThrow()
    expect(()=>user('SELECT * FROM canvas_private.live_speech_dispatches')).toThrow()
  })
  it('offers interactive captions without site setup and charges only against the approved global policy',()=>{
    const start=liveSpeech()
    pg.db('DELETE FROM public.canvas_site_features; DELETE FROM canvas_private.media_policies')
    const flags=`SELECT public.read_canvas_features('${site}')`
    expect(rpc(flags)).toEqual({editor:true,assistant:true,media:false,transcription:true})
    expect(JSON.parse(user(flags,ids.foreign))).toEqual({editor:false,assistant:false,media:false,transcription:false})
    expect(rpc(inspect)).toMatchObject({media:false,transcription:true})
    expect(rpc(`SELECT public.read_screen_assistant_features('${site}')`)).toEqual({assistant:false})
    expect(rpc(start)).toEqual({error:{code:'transcription_disabled'}})
    for(const role of ['anon','authenticated','service_role','screen_turn_runtime']) {
      expect(()=>asRole(pg,role,'SELECT * FROM canvas_private.live_speech_default')).toThrow(/42501/)
      expect(()=>asRole(pg,role,'DELETE FROM canvas_private.live_speech_default')).toThrow(/42501/)
    }
    pg.db(`INSERT INTO canvas_private.live_speech_default(model,daily_windows,expires_at) VALUES('fixture-model',3,now()+interval '1 day')`)
    expect(rpc(start.replace('fixture-model','different'))).toEqual({error:{code:'transcription_disabled'}})
    expect(rpc(start.replace('5000)','120000)'))).toEqual({error:{code:'quota_exceeded'}})
    pg.db(`INSERT INTO public.openrouter_customer_connections(site_id,selected) VALUES('${site}',true)`)
    expect(rpc(start)).toEqual({error:{code:'transcription_disabled'}})
    pg.db('DELETE FROM public.openrouter_customer_connections')
    expect(pg.db('SELECT count(*) FROM debits')).toBe('0')
    expect(rpc(start.replace('5000)','30001)'))).toMatchObject({dispatch:true})
    expect(rpc(start)).toEqual({error:{code:'transcription_unconfirmed'}})
    expect(pg.db('SELECT sum(amount),count(*) FROM debits')).toBe('0.2|1')
    expect(pg.db('SELECT count(*) FROM canvas_private.media_policies')).toBe('0')
    expect(pg.db('SELECT count(*) FROM canvas_private.media_jobs')).toBe('0')
  })
  it('never falls through a tenant restriction to the default speech policy',()=>{
    const start=liveSpeech(),disabled={error:{code:'transcription_disabled'}}
    pg.db(`INSERT INTO canvas_private.live_speech_default(model,daily_windows,expires_at) VALUES('fixture-model',240,now()+interval '1 day')`)
    expect(rpc(start.replace('5000)','90000)'))).toEqual({error:{code:'quota_exceeded'}})
    pg.db(`UPDATE canvas_private.media_policies SET expires_at=now()-interval '1 day'`)
    expect(rpc(start)).toEqual(disabled)
    pg.db(`UPDATE canvas_private.media_policies SET expires_at=now()+interval '1 day',model='other'`)
    expect(rpc(start)).toEqual(disabled)
    pg.db(`UPDATE canvas_private.media_policies SET model='fixture-model',payer='customer',connection_id=gen_random_uuid(),credential_version=1,policy_version=1`)
    expect(rpc(start)).toEqual(disabled)
    pg.db('DELETE FROM canvas_private.media_policies; UPDATE canvas_site_features SET media_enabled=false')
    expect(rpc(inspect)).toMatchObject({media:false,transcription:false})
    expect(()=>rpc(start)).toThrow(/42501/)
    pg.db('DELETE FROM canvas_site_features; UPDATE canvas_private.live_speech_default SET expires_at=now()')
    expect(rpc(start)).toEqual(disabled)
    expect(pg.db('SELECT count(*) FROM debits')).toBe('0')
  })
  it('keeps the head private; only the non-login RPC owner can call the narrow helper',()=>{
    const roles=`(VALUES ('anon'),('authenticated'),('service_role'),('screen_turn_runtime')) roles(r)`
    expect(pg.db(`SELECT r FROM ${roles} WHERE has_schema_privilege(r,'connector_result_private','USAGE') OR
      has_table_privilege(r,'${head}','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
      has_any_column_privilege(r,'${head}','SELECT,INSERT,UPDATE,REFERENCES')`)).toBe('')
    expect(pg.db(`SELECT r FROM ${roles} WHERE has_function_privilege(r,'${headFn}','EXECUTE')`)).toBe('screen_turn_runtime')
    expect(pg.db(`SELECT proowner::regrole,prosecdef,'search_path=""'=ANY(proconfig) FROM pg_proc WHERE oid='${headFn}'::regprocedure`)).toBe('postgres|t|t')
    expect(pg.db(`SELECT rolcanlogin,rolbypassrls,rolsuper FROM pg_roles WHERE rolname='screen_turn_runtime'`)).toBe('f|f|f')
    for(const fn of ['inspect_native_canvas(uuid,uuid,uuid,text)','write_native_canvas(uuid,uuid,uuid,text,jsonb,text,uuid[])']){
      expect(pg.db(`SELECT proowner::regrole,prosecdef FROM pg_proc WHERE oid='public.${fn}'::regprocedure`)).toBe('screen_turn_runtime|t')
      expect(pg.db(`SELECT r FROM ${roles} WHERE r<>'screen_turn_runtime' AND has_function_privilege(r,'public.${fn}','EXECUTE')`)).toBe('authenticated')
    }
  })
  it('refuses installation with disabled or conditionally bypassed prerequisite triggers',()=>{
    // Run the entire pending migration again. The named dependency error must
    // occur in preflight, before any attempt to recreate the native objects.
    pg.db('ALTER TABLE instance_logs DISABLE TRIGGER assistant_lead_bulk_session_guard')
    expect(()=>pg.db(migration(file))).toThrow(/Install protected interactive user actions first/)
    pg.db(`ALTER TABLE instance_logs ENABLE TRIGGER assistant_lead_bulk_session_guard;
      ALTER TABLE instance_logs DISABLE TRIGGER ask_record_head;`)
    expect(()=>pg.db(migration(file))).toThrow(/Install the protected Ask record turn head first/)
    pg.db(`DROP TRIGGER ask_record_head ON instance_logs;
      CREATE TRIGGER ask_record_head AFTER INSERT ON instance_logs FOR EACH ROW WHEN (NEW.trusted_user_action AND false)
      EXECUTE FUNCTION connector_result_private.advance_record_turn();`)
    expect(()=>pg.db(migration(file))).toThrow(/Install the protected Ask record turn head first/)
  })
  it('reads the protected watermark, not the latest visible log, and never revives a superseded action',()=>{
    // Neither an untrusted producer, a non-action log nor an older trusted
    // insertion changes the current epoch. Supersession needs no Canvas proof.
    user(insertAction(uuid(910)))
    pg.db(`${insertAction(uuid(911),{},false)};${insertAction(uuid(912),{},true,'info')};${insertAction(uuid(899))}`)
    expect(rpc(inspect)).toMatchObject({action_id:action})
    pg.db(supersede);pg.db(`DELETE FROM instance_logs WHERE id='${newer}'`)
    expect(pg.db(`SELECT action_id FROM ${head}`)).toBe(newer)
    expect(()=>rpc(inspect)).toThrow(/42501/);expect(()=>rpc(create)).toThrow(/42501/)
    // Simulate missing prerequisite data; no log-scan fallback even if the
    // original running row, host proof and every user permission still match.
    pg.db(`DELETE FROM ${head}`)
    expect(()=>rpc(inspect)).toThrow(/42501/);expect(()=>rpc(create)).toThrow(/42501/)
    expect(savedRows()).toBe('0|0')
  })
  it('rejects a log whose identity matches the head but whose admission timestamp does not',()=>{
    pg.db(`UPDATE instance_logs SET created_at=created_at+interval '1 second' WHERE id='${action}'`)
    expect(()=>rpc(inspect)).toThrow(/42501/);expect(()=>rpc(create)).toThrow(/42501/)
    expect(savedRows()).toBe('0|0')
  })
  it('holds the head through a real write and commit, then denies even its journal replay',async()=>{
    const [writer,ingress]=await Promise.all([pg.open(),pg.open()])
    const saved=await writer.execute(actorSql(withClaims(`BEGIN;${create}`)))
    expect(JSON.parse(saved)).toMatchObject({version:1,saved:true})
    const arrival=captureSql(ingress.execute(supersede))
    await pg.waitOn(ingress.pid,writer.pid,'row')
    expect(savedRows()).toBe('0|0')
    await writer.execute('COMMIT');expect((await arrival).error).toBe('')
    expect(pg.db(`SELECT action_id FROM ${head}`)).toBe(newer)
    expect(()=>rpc(create)).toThrow(/42501/);expect(()=>rpc(inspect)).toThrow(/42501/)
    expect(savedRows()).toBe('1|1')
  })
  it('waits for earlier supersession and rejects an already-attested commit without a revision or receipt',async()=>{
    const html=stage(clip),sql=write({action:'create',title:'Deck',html})
    const {sha256,input_hash}=rpc(sql).binding_required
    const op=pg.db('SELECT operation_id FROM canvas_private.binding_prepares')
    expect(asRole(pg,'canvas_source_attester',`SELECT public.canvas_attest_bindings('${ids.owner}','${site}','${op}','${sha256}','${input_hash}',${json(deriveCanvasBindings(html))})`)).toBe('t')
    const [ingress,writer]=await Promise.all([pg.open(),pg.open()])
    await ingress.execute(`BEGIN;${supersede}`)
    const attempt=captureSql(writer.execute(actorSql(withClaims(sql))))
    await pg.waitOn(writer.pid,ingress.pid,'row')
    await ingress.execute('COMMIT');expect((await attempt).error).toMatch(/42501/)
    expect(()=>rpc(inspect)).toThrow(/42501/);expect(savedRows()).toBe('0|0')
  })
  it('requires the original action, prevents forged authorship, and rejects even RLS-visible read-only shares',()=>{
    expect(rpc(inspect)).toMatchObject({site_id:site,instance_id:instance,actor_id:ids.owner,media:true})
    expect(()=>user(inspect.replace(proof,randomBytes(32).toString('hex')))).toThrow()
    expect(()=>asRole(pg,'service_role',inspect)).toThrow()
    expect(()=>user(`UPDATE instance_logs SET details=jsonb_set(details,'{native_canvas_owner_hash}',${json(hash('replacement'))}) WHERE id='${action}'`)).toThrow()
    expect(()=>user(`INSERT INTO instance_logs(details) VALUES(${json({native_canvas_owner_hash:hash('fake')})})`)).toThrow(/42501/)
    pg.db(`UPDATE site_members SET restrict_to_assigned_only=true WHERE user_id='${ids.collaborator}';UPDATE instance_logs SET user_id='${ids.collaborator}' WHERE id='${action}'`)
    expect(user(`SELECT count(*) FROM remote_instances WHERE id='${instance}'`,ids.collaborator)).toBe('1')
    expect(()=>user(inspect,ids.collaborator)).toThrow()
    pg.db(`UPDATE instance_logs SET user_id='${ids.owner}',details=jsonb_set(details,'{assistant_recovery,respawnCount}','1') WHERE id='${action}'`)
    expect(()=>rpc(inspect)).toThrow()
  })
  it('attests and commits a real revision once, verifies actor journal, and rechecks rollout and status after prepare',()=>{
    const c={action:'create',title:'Deck',html:stage(clip)},sql=write(c)
    const challenge=rpc(sql);expect(challenge).toMatchObject({binding_required:{html:c.html}})
    const op=pg.db(`SELECT left(encode(sha256(convert_to('native-canvas-op:v1:${action}:${proof}','UTF8')),'hex'),32)::uuid`)
    expect(op).not.toBe(action);const {sha256,input_hash}=challenge.binding_required
    expect(asRole(pg,'canvas_source_attester',`SELECT public.canvas_attest_bindings('${ids.owner}','${site}','${op}','${sha256}','${input_hash}',${json(deriveCanvasBindings(c.html))})`)).toBe('t')
    pg.db(`UPDATE canvas_site_features SET assistant_enabled=false WHERE site_id='${site}'`);expect(()=>rpc(sql)).toThrow()
    pg.db(`UPDATE canvas_site_features SET assistant_enabled=true WHERE site_id='${site}'`)
    user(`UPDATE instance_logs SET details=jsonb_set(details,'{status}','"stopped"') WHERE id='${action}'`)
    expect(()=>rpc(sql)).toThrow(/42501/)
    expect(()=>user(`UPDATE instance_logs SET details=${json(details)} WHERE id='${action}'`)).toThrow(/42501/)
    pg.db(`UPDATE instance_logs SET details=${json(details)} WHERE id='${action}'`)
    const saved=rpc(sql);expect(saved).toMatchObject({saved:true,changed:true,version:1});expect(rpc(sql)).toEqual(saved)
    expect(rpc(`SELECT public.canvas_operation('${site}','${op}')`)).toEqual(saved)
    expect(pg.db(`SELECT producer FROM canvas_versions WHERE canvas_id='${saved.canvas_id}'`)).toBe('agent')
    expect(rpc(write({...c,title:'Two'}))).toEqual({error:{code:'operation_mismatch'}})
    expect(rpc(write({action:'patch',canvas_id:saved.canvas_id,expected_version:1,changes:[{old_text:'Presentation',new_text:'Other'}]},'Another title'))).toEqual({error:{code:'stale_selection'}})
    expect(rpc(`SELECT public.native_canvas_title('${site}','deck')`)).toEqual([{canvas_id:saved.canvas_id,title:'Deck',head_version:1}])
    expect(pg.db('SELECT count(*) FROM canvas_versions')).toBe('1')
  })
})