/** @jest-environment node */
import { actorSql, ids, installSiteFixture, isolatedPostgres, migration, postgresAvailable, uuid } from '../security/isolated-postgres'

const suite = postgresAvailable ? describe : describe.skip
const id = uuid(81), runner = uuid(82), sid = uuid(83), stamp = '2026-12-22T00:02:50.610336Z'
const reopen = `SELECT public.reopen_requirement_from_web('${id}','${ids.site}','on-review','backlog','${stamp}','pending',false)`
const draft = `SELECT public.save_requirement_draft_from_web('${id}','${ids.site}','${stamp}',
  '{"title":"Edited","description":"Scope","instructions":"Revised","source":"","type":"research","priority":"medium","budget":0,
    "workflow_nodes":[],"workflow_connections":[],"status":"done","requirement_execution_generation":0}')`

suite('manual requirement reopening in disposable PostgreSQL', () => {
  const pg = isolatedPostgres(), db = pg.db
  const row = () => JSON.parse(db('SELECT to_jsonb(r) FROM requirements r'))
  beforeAll(() => pg.start(), 30000)
  afterAll(() => pg.stop())
  beforeEach(() => {
    installSiteFixture(db)
    db(`ALTER TABLE site_members ADD COLUMN restrict_to_assigned_only boolean DEFAULT false;
      CREATE FUNCTION current_user_has_location_restrictions() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION site_user_has_effective_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION agent_requirement_runner_allowed(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $2='${runner}'::uuid $$;
      CREATE TYPE requirement_type AS ENUM ('research');
      CREATE TABLE requirements(id uuid PRIMARY KEY, site_id uuid, user_id uuid, status text, completion_status text,
        metadata jsonb, cycle text, updated_at timestamptz, cron_lock_active boolean, cron_lock_expires_at timestamptz,
        title text,description text,type requirement_type,priority text,source text,instructions text,budget numeric);
      CREATE TABLE harness_requirement_runs(requirement_id uuid, site_id uuid, session_id uuid, generation integer,
        pause_reason text,next_run_at timestamptz);
      CREATE TABLE harness_sessions(id uuid,site_id uuid,user_id uuid,snapshot jsonb,lease_expires_at timestamptz,sandbox_cleanup_token text);
      CREATE TABLE requirement_commands(requirement_id uuid,applied_at timestamptz);
      CREATE TABLE requirement_economic_pauses(requirement_id uuid);
      CREATE TABLE instance_plans(site_id uuid,instance_id uuid,status text,metadata jsonb);
      INSERT INTO requirements(id,site_id,user_id,status,completion_status,metadata,updated_at,budget)
        VALUES('${id}','${ids.site}','${ids.owner}','on-review','pending',
          '{"runner_instance_id":"${runner}","execution_environment":"cloud","requirement_execution_generation":6}','${stamp}',0);
      INSERT INTO harness_requirement_runs VALUES('${id}','${ids.site}','${sid}',6,null,null);
      INSERT INTO harness_sessions VALUES('${sid}','${ids.site}','${ids.owner}',
        '{"status":"completed","reason":"partial","request":{"requirementId":"${id}"},"messages":["1/99"],"uncertainOperations":["keep"]}',null,null);
      GRANT SELECT, UPDATE ON requirements TO authenticated;
      ALTER TABLE requirements ENABLE ROW LEVEL SECURITY;
      CREATE POLICY visible ON requirements USING (user_id=auth.uid());`)
    db(migration('20261222010000_reopen_requirement_from_web.sql'))
  })

  it('advances only the requirement and preserves the runner, session and budget across simultaneous clicks', async () => {
    const before = db('SELECT snapshot FROM harness_sessions')
    const results = await Promise.allSettled([pg.concurrent(actorSql(reopen)), pg.concurrent(actorSql(reopen))])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(row()).toMatchObject({ status: 'backlog', completion_status: 'pending', budget: 0,
      metadata: { requirement_execution_generation: 7, runner_instance_id: runner, execution_environment: 'cloud' } })
    expect(db('SELECT generation FROM harness_requirement_runs')).toBe('6')
    expect(db('SELECT snapshot FROM harness_sessions')).toBe(before)
    expect(() => pg.call(draft)).toThrow('Stale requirement')
    db("UPDATE requirements SET status='on-review'")
    expect(() => pg.call(reopen)).toThrow('Stale requirement')
  })

  it('saves the revised draft without changing lifecycle fields, then rebuilds against its new revision', () => {
    const revision = JSON.parse(pg.call(draft)).updated_at
    expect(row()).toMatchObject({ status: 'on-review', instructions: 'Revised', metadata: { requirement_execution_generation: 6 } })
    const build = reopen.replace(stamp, revision).replace('backlog','in-progress').replace('false','true')
    expect(JSON.parse(pg.call(build))).toMatchObject({ id, status: 'in-progress', completion_status: 'pending' })
    expect(row().cycle).toBeTruthy()
    expect(row().metadata.requirement_execution_generation).toBe(7)
  })

  it.each([ids.admin, ids.coOwner])('allows a site manager to reopen with update permission: %s', actor => {
    expect(JSON.parse(pg.call(reopen,actor)).status).toBe('backlog')
  })

  it('requires unrestricted access for managers editing another user’s requirement', () => {
    db(`UPDATE site_members SET restrict_to_assigned_only=true WHERE user_id='${ids.admin}'`)
    expect(() => pg.call(reopen,ids.admin)).toThrow('Access denied')
    db('CREATE OR REPLACE FUNCTION current_user_has_location_restrictions() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$')
    expect(() => pg.call(reopen)).toThrow('Access denied')
  })

  it('reopens a completed item as pending and preserves a zero budget', () => {
    db("UPDATE requirements SET status='done', completion_status='completed'")
    expect(JSON.parse(pg.call(reopen.replace('on-review','done').replace('pending','completed')))).toMatchObject({
      id, status: 'backlog', completion_status: 'pending',
    })
    expect(row().budget).toBe(0)
  })

  it('rejects denied identities, cross-site scope and direct anonymous execution', () => {
    for (const actor of [ids.foreign, ids.inactive, ids.marketing, ids.collaborator]) expect(() => pg.call(reopen, actor)).toThrow('Access denied')
    for (const role of ['anon','service_role']) expect(() => pg.call(reopen,ids.owner,role)).toThrow('permission denied')
    expect(() => pg.call(reopen.replace(ids.site,ids.otherSite))).toThrow('Access denied')
    expect(() => pg.call(draft,ids.admin)).toThrow('Stale requirement')
    expect(row().status).toBe('on-review')
  })

  it.each([
    `UPDATE requirements SET metadata=metadata||'{"execution_hold":{}}'`,
    `UPDATE requirements SET metadata=metadata||'{"user_paused":true}'`,
    `UPDATE requirements SET metadata=metadata||'{"requirement_execution_generation":"bad"}'`,
    `UPDATE requirements SET cron_lock_active=true`,
    `UPDATE harness_requirement_runs SET generation=5`,
    `UPDATE harness_sessions SET snapshot=snapshot||'{"status":"paused"}'`,
    `UPDATE harness_sessions SET snapshot=snapshot||'{"status":"cancelled"}'`,
    `UPDATE harness_sessions SET lease_expires_at=now()+interval '1 hour'`,
    `UPDATE harness_sessions SET user_id='${ids.foreign}'`,
    `INSERT INTO requirement_commands VALUES('${id}',null)`,
    `INSERT INTO requirement_economic_pauses VALUES('${id}')`,
    `INSERT INTO instance_plans VALUES('${ids.site}','${runner}','paused','{}')`,
  ])('does not supersede a guard: %s', change => {
    db(change)
    const before = row()
    expect(() => pg.call(reopen)).toThrow()
    expect(row()).toEqual(before)
  })
})