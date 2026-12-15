/** @jest-environment node */
import { command, create, hidden, history, ids, postgresAvailable, site, snapshot, uuid } from './fixture'
import { admitCanvasTurn, asRole, attest, pin, prepare, refs, screenWrite, useBindingPg, worker } from './binding-fixture'
import { assets, clip, stage } from './binding-scene'

;(postgresAvailable ? describe : describe.skip)('C13 revision identity and read authority on PostgreSQL', () => {
  const pg = useBindingPg(), html = stage(clip)

  it('history distinguishes a scoped write from an editor save without trusting a command producer field', () => {
    const id = pg.rpc(create(501,'Base')).canvas_id, request = uuid(502), owner = 'fixture-agent'
    admitCanvasTurn(pg,id,1,request,owner)
    const input = {action:'replace',canvas_id:id,expected_version:1,html}, sql = screenWrite(request,503,input,owner)
    const c = prepare(pg,sql,html,input,request); attest(pg,503,c); expect(pg.rpc(sql)).toMatchObject({saved:true,version:2})
    const list = pg.rpc(history(id)).items
    expect(list).toMatchObject([{version:2,author_id:ids.owner,change_kind:'replace',producer:'agent'},
      {version:1,author_id:ids.owner,change_kind:'create',producer:'editor'}])
  })
  function queuedClip() {
    const input = {action:'create',title:'Clip',html}, sql = command(520,input)
    const c = prepare(pg,sql,html,input); attest(pg,520,c)
    const saved = pg.rpc(sql); expect(saved).toMatchObject({saved:true,version:1})
    const id = saved.canvas_id as string
    const job = pg.db(`SELECT id FROM canvas_private.media_jobs WHERE (canvas_id,version,actor,status)=('${id}',1,'${ids.owner}','queued')`)
    expect(job).not.toBe('')
    return {id,job}
  }

  // Observe the private predicate in a definer context like its RPC callers. This
  // session-local observer returns only a boolean; it grants no job/table/RPC rights.
  const allowed = (job:string, role:string, jwt:object) => pg.db(`CREATE FUNCTION pg_temp.origin_allowed() RETURNS boolean
    LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT canvas_private.job_allowed(j)
    FROM canvas_private.media_jobs j WHERE j.id='${job}' $$;
    SET ROLE ${role}; SET request.jwt.claims='${JSON.stringify(jwt)}'; SELECT pg_temp.origin_allowed()`)
  const owner = {role:'authenticated',sub:ids.owner}
  it('job_allowed requires the authenticated gateway role, JWT role and original subject independently', () => {
    const {id,job} = queuedClip()
    // A second licensed actor can read this same layer but did not originate the job.
    pg.db(`CREATE POLICY fixture_shared_clip ON assets FOR SELECT TO authenticated
      USING (id='${assets.video.id}' AND auth.uid()='${ids.collaborator}')`)
    expect(pg.rpc(refs(id,1,'talk'),ids.collaborator)).toMatchObject({status:'queued'})
    const decisions = {
      original: allowed(job,'authenticated',owner),
      noSubject: allowed(job,'authenticated',{role:'authenticated'}),
      otherReader: allowed(job,'authenticated',{...owner,sub:ids.collaborator}),
      wrongJwtRole: allowed(job,'authenticated',{...owner,role:worker}),
      wrongGatewayRole: allowed(job,worker,owner),
    }
    expect(decisions).toEqual({original:'t',noSubject:'f',otherReader:'f',wrongJwtRole:'f',wrongGatewayRole:'f'})
  })

  it('checks the original layer and restrictive revision policy with the current claims, not the visible clone', () => {
    const {id,job} = queuedClip()
    const copy = pg.rpc(command(521,{action:'clone_version',canvas_id:id,version:1,title:'Same clip'})).canvas_id
    const frame = uuid(522)
    pg.db(`INSERT INTO canvas_private.media_refs(id,job_id,kind,from_ms,to_ms,width,height,jpeg)
      VALUES ('${frame}','${job}','frame',2000,2000,1,1,decode('/9j/2Q==','base64'))`)
    const pixel = (canvas:string) => `SELECT public.canvas_media_frame('${site}','${canvas}',1,'talk','${frame}')`
    const originAllowed = (claims:object) => allowed(job,'authenticated',claims)
    expect(originAllowed(owner)).toBe('t')
    expect(pg.rpc(pixel(id))).toMatchObject({jpeg:'/9j/2Q=='})
    pg.db(`CREATE POLICY fixture_revoke_origin ON canvas_versions AS RESTRICTIVE FOR SELECT TO authenticated
      USING (auth.uid()<>'${ids.owner}' OR canvas_id<>'${id}' OR version<>1 OR auth.jwt()->>'fixture_origin_access'='read')`)
    for (const query of [pin(id,1,assets.video),refs(id,1,'talk'),pixel(id)]) expect(pg.rpc(query)).toEqual(hidden)
    expect(pg.rpc(pixel(copy))).toMatchObject({jpeg:'/9j/2Q=='})
    expect(pg.rpc(pin(copy,1,assets.video))).toMatchObject({digest:assets.video.digest})
    expect(originAllowed(owner)).toBe('f')
    // A reconstruction from just sub/role would lose this policy-relevant claim.
    const reader = {...owner,fixture_origin_access:'read'}
    expect(originAllowed(reader)).toBe('t')
    // The revision and asset pin still exist, but only the clone now has this layer.
    pg.db(`DELETE FROM canvas_private.media_layers WHERE canvas_id='${id}' AND version=1 AND layer_id='talk'`)
    expect(pg.rpc(pixel(copy))).toMatchObject({jpeg:'/9j/2Q=='})
    expect(originAllowed(reader)).toBe('f')
  })
  const subjects = [['absent',undefined], ['different',ids.foreign], ['matching',ids.owner]] as const
  const asWorker = (sub:string | undefined,sql:string) => pg.db(`SET ROLE ${worker};
    SET request.jwt.claims='${JSON.stringify({role:worker,sub})}'; ${sql}`)
  const claim = 'SELECT public.canvas_media_claim() IS NULL'
  it.each(subjects)('a worker with %s sub gets no claim, lease, or source proof', (_name,sub) => {
    const {job} = queuedClip()
    expect(asWorker(sub,claim)).toBe('t')
    expect(pg.db(`SELECT status,reason,lease IS NULL,expires IS NULL,attempts FROM canvas_private.media_jobs WHERE id='${job}'`))
      .toBe('blocked|admission_unavailable|t|t|0')
  })

  it.each(subjects)('a worker with %s sub cannot download, probe, begin or complete even with a live fixture lease', (_name,sub) => {
    const {id,job} = queuedClip(), lease = uuid(523), operation = uuid(524)
    const work = (sql:string) => asWorker(sub,sql)
    // Only the fixture owner installs the lease. Each denied stage gets otherwise
    // valid inputs, including an exact dispatching marker for completion.
    const live = `UPDATE canvas_private.media_jobs SET status='processing',reason=NULL,lease='${lease}',expires=now()+interval '8 minutes' WHERE id='${job}'`
    expect(pg.db(`${live} RETURNING expires>clock_timestamp()`)).toBe('t')
    const object = `SELECT count(*) FROM storage.objects WHERE id='${assets.video.object}' AND name='${assets.video.key}'`
    expect(pg.call(object)).toBe('1'); expect(work(object)).toBe('0')
    const args = `'${job}','${lease}'`, op = `'${operation}'`
    const probe = `SELECT public.canvas_media_probe(${args},8000,true,true,'[{"at_ms":2000,"width":1,"height":1,"jpeg":"/9j/2Q=="}]',true)`
    const begin = `SELECT public.canvas_media_begin_window(${args},0,8000,false)`
    const complete = `SELECT public.canvas_media_complete(${args},${op},'Should not be recorded',NULL)`
    for (const call of [claim,probe,begin,complete,`SELECT public.canvas_media_halt(${args},'policy_disabled')`]) {
      for (const role of ['authenticated','anon','service_role','canvas_source_attester']) {
        expect(()=>asRole(pg,role,call)).toThrow(/42501:.*permission denied for function/)
      }
    }
    const deniedLease = /42501:.*Lease or source unavailable/
    expect(()=>work(probe)).toThrow(deniedLease)
    expect(pg.db(`SELECT duration IS NULL AND has_audio IS NULL FROM canvas_private.media_jobs WHERE id='${job}'`)).toBe('t')
    pg.db(`UPDATE canvas_private.media_jobs SET duration=8000,has_audio=true,has_video=true,frames_ok=true WHERE id='${job}'`)
    expect(()=>work(begin)).toThrow(deniedLease)
    expect(pg.db('SELECT count(*) FROM canvas_private.media_windows')).toBe('0')
    pg.db(`INSERT INTO canvas_private.media_windows(job_id,from_ms,to_ms,operation_id,status) VALUES ('${job}',0,8000,${op},'dispatching')`)
    expect(()=>work(complete)).toThrow(deniedLease)
    expect(pg.db(`SELECT status FROM canvas_private.media_windows WHERE operation_id=${op}`)).toBe('dispatching')
    expect(work(object)).toBe('0')
    expect(pg.rpc(refs(id,1,'talk'))).toMatchObject({status:'processing',coverage:[],items:[]})
    expect(pg.db(`SELECT (SELECT count(*) FROM canvas_private.media_refs),(SELECT count(*) FROM canvas_private.media_spend),(SELECT count(*) FROM debits)`)).toBe('0|0|0')
  })

  it('hiding a source revision also denies its pinned reads and worker admission', () => {
    const input = {action:'create',title:'Private revision',html}, sql = command(510,input)
    const c = prepare(pg,sql,html,input); attest(pg,510,c); const id = pg.rpc(sql).canvas_id
    expect(pg.rpc(command(511,{action:'replace',canvas_id:id,expected_version:1,html:'<p>Public to this actor</p>'})).version).toBe(2)
    expect(pg.rpc(pin(id,1,assets.video))).toMatchObject({digest:assets.video.digest})
    pg.db(`CREATE POLICY fixture_revision_acl ON canvas_versions AS RESTRICTIVE FOR SELECT TO authenticated USING (version<>1)`)
    expect(pg.rpc(snapshot(id,1))).toEqual(hidden); expect(pg.rpc(snapshot(id,2))).toMatchObject({version:2})
    expect(pg.rpc(pin(id,1,assets.video))).toEqual(hidden); expect(pg.rpc(refs(id,1,'talk'))).toEqual(hidden)
    expect(asRole(pg,worker,'SELECT public.canvas_media_claim() IS NULL')).toBe('t')
    expect(pg.db('SELECT (SELECT count(*) FROM canvas_private.media_spend),(SELECT count(*) FROM debits)')).toBe('0|0')
  })
})
