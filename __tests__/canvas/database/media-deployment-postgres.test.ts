/** @jest-environment node */
import { installSiteFixture, isolatedPostgres, migration, postgresAvailable } from '../../security/isolated-postgres'
import { actorSql, coreMigrations, deployed, ids, site, uuid } from './fixture'

// This harness's bootstrap superuser is auditor, NOT postgres. Reconnect on the
// same disposable socket so session_user as well as current_user is the executor.
const pg = isolatedPostgres()
const db = (sql: string, user = 'auditor') => pg.db(`\\connect media_deployment ${user}\n\\set VERBOSITY verbose\n${sql}`)
const executor = (sql: string) => db(sql, 'postgres')
const media = '11000_canvas_media_storage', worker = '11300_canvas_media_worker'
const screen = '13000_screen_assistant_admission', roles = '14600_canvas_media_execution_roles'
const bindings = '25000_canvas_html5_bindings'
const apply = (name: string, user = 'postgres') => db(migration(`202612100${name}.sql`), user)
const admin = () => db('GRANT authenticated TO postgres WITH ADMIN OPTION')
const claim = 'public.canvas_media_claim()'
const attestSource = 'public.canvas_attest_source(uuid,uuid,uuid,text,text,int,uuid,text)'
const attestBindings = 'public.canvas_attest_bindings(uuid,uuid,uuid,text,text,jsonb)'
const writeScreen = 'public.write_screen_canvas(uuid,uuid,int,uuid,jsonb,text)'
const visible = 'canvas_private.visible_source(uuid,uuid)'
const reader = 'canvas_source_reader', runtime = 'screen_turn_runtime'
const attester = 'canvas_source_attester', mediaWorker = 'canvas_media_worker'
const owner = (fn: string) => db(`SELECT proowner::regrole FROM pg_proc WHERE oid='${fn}'::regprocedure`)
const call = (role: string, sql: string, who = ids.owner) => db(actorSql(sql, who, role), 'authenticator')

// Assert effective EXECUTE (including PUBLIC, default privileges and memberships),
// not just that the migration text names the expected grantee.
function expectExecute(fn: string, allowed: string[]) {
  const callers = ['anon', 'authenticated', 'service_role', attester, mediaWorker, reader, runtime]
  const grants = db(`SELECT rolname FROM pg_roles WHERE rolname IN (${callers.map(r => `'${r}'`).join(',')})
    AND has_function_privilege(oid,'${fn}','EXECUTE') ORDER BY rolname`)
  expect({ fn, grants: grants.split('\n').filter(Boolean) }).toEqual({ fn, grants: [...allowed].sort() })
}

function baseline() {
  pg.start()
  pg.db("CREATE DATABASE media_deployment TEMPLATE template0 ENCODING 'UTF8' OWNER postgres")
  installSiteFixture(db)
  // Representative legacy-first lookup, not a claim to know the hosted body.
  db(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),auth.jwt()->>'sub')::uuid $$`)
  db(`ALTER ROLE postgres LOGIN CREATEROLE NOBYPASSRLS;
    ALTER SCHEMA public OWNER TO postgres;
    GRANT REFERENCES ON public.sites TO postgres;
    GRANT authenticated TO postgres; -- deliberately NOT WITH ADMIN OPTION yet
    CREATE ROLE authenticator LOGIN NOINHERIT;
    GRANT anon,authenticated,service_role TO authenticator;
    ALTER TABLE site_members ADD id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      ADD blocked_screens text[] DEFAULT '{}', ADD license_suspended boolean DEFAULT false,
      ADD manually_disabled boolean DEFAULT false, ADD restrict_to_assigned_only boolean DEFAULT false,
      ADD created_at timestamptz DEFAULT now();
    CREATE TABLE site_member_location_restrictions(site_id uuid,site_member_id uuid);
    CREATE FUNCTION effective_site_plan(uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'enterprise'::text $$;`)
  const licensing = migration('20261019220003_startup_trial_licensing.sql')
  db(deployed(licensing, 'CREATE FUNCTION public.site_member_has_effective_license('))
  db(deployed(licensing, 'CREATE OR REPLACE FUNCTION public.current_user_site_role('))
  const location = migration('20261020030000_location_enforcement_scope.sql')
  for (const fn of ['current_user_has_location_restrictions()', 'current_user_has_site_location_restrictions(']) {
    db(deployed(location, `CREATE FUNCTION public.${fn}`))
  }
  executor(migration('20261123233000_workspace_screen_scope.sql'))
  // Synthetic external relations only. No billing, Storage service or hosted catalog.
  executor(`CREATE SCHEMA storage; GRANT USAGE ON SCHEMA storage TO authenticated;
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint);
    CREATE TABLE storage.objects(id uuid,bucket_id text,name text,metadata jsonb,version text,owner_id text,
      archived_at timestamptz,is_delete_marker boolean NOT NULL DEFAULT false);
    CREATE TABLE assets(id uuid PRIMARY KEY,site_id uuid,user_id uuid,name text,is_public boolean,file_path text,file_type text,file_size int);
    ALTER TABLE assets ENABLE ROW LEVEL SECURITY; ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON assets,storage.objects TO authenticated;
    CREATE POLICY fixture_asset_owner ON assets FOR SELECT TO authenticated USING(user_id=auth.uid());
    CREATE TABLE remote_instances(id uuid PRIMARY KEY);
    CREATE TABLE instance_nodes(id uuid PRIMARY KEY,type text,updated_at timestamptz);
    CREATE TABLE instance_logs(log_type text,trusted_user_action boolean,details jsonb);
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon,authenticated,service_role;`)
  for (const file of coreMigrations) executor(migration(file))
  apply('10900_canvas_source_uploads')
  expect(executor(`SELECT session_user,current_user,rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname=current_user`))
    .toBe('postgres|postgres|f|f|t')
}

function throughReads() {
  admin()
  for (const file of [media, '11100_canvas_media_bindings', '11200_canvas_media_reads']) apply(file)
}
function throughWorker() {
  throughReads()
  apply(worker)
}
function throughLibrary() {
  throughWorker()
  for (const file of ['12000_canvas_workspace_scope', screen, '14000_canvas_source_object_admission', '14500_canvas_verified_library']) apply(file)
}

function expectNoMedia() {
  expect(db(`SELECT to_regrole('canvas_source_reader') IS NULL, to_regprocedure('${visible}') IS NULL,
    to_regclass('canvas_private.verified_sources') IS NULL`)).toBe('t|t|t')
}

;(postgresAvailable ? describe : describe.skip)('Canvas migration executor rights (disposable PostgreSQL)', () => {
  beforeEach(baseline, 30000)
  afterEach(() => pg.stop())

  it('11000: CREATEROLE and ordinary authenticated membership cannot delegate authenticated', () => {
    expect(() => apply(media)).toThrow(/42501:.*permission denied to grant role "authenticated"/)
    expectNoMedia()
  })

  it('11000: granting the reader to postgres does not let a different executor transfer ownership', () => {
    db(`CREATE ROLE other_executor LOGIN CREATEROLE;
      GRANT authenticated TO other_executor WITH ADMIN OPTION;
      GRANT CREATE ON SCHEMA public TO other_executor;
      GRANT CREATE ON SCHEMA canvas_private TO other_executor WITH GRANT OPTION;`)
    expect(() => apply(media, 'other_executor')).toThrow(/42501:.*must be able to SET ROLE "canvas_source_reader"/)
    expectNoMedia()
  })

  it('11000/11300: install without the legacy parameter privilege or any impersonation in the function bodies', () => {
    expect(() => executor(`CREATE FUNCTION public.fixture_parameter_probe() RETURNS int LANGUAGE sql
      SET request.jwt.claim.sub='' AS $$ SELECT 1 $$`)).toThrow(/42501:.*permission denied to set parameter/)
    throughWorker()
    for (const name of [media,worker]) {
      expect(migration(`202612100${name}.sql`)).not.toMatch(/request\.jwt\.claim|set_config\s*\(|\bSET\s+(?:LOCAL\s+)?ROLE\b/i)
    }
    expect(db(`SELECT to_regprocedure('${claim}') IS NOT NULL,
      to_regprocedure('canvas_private.job_allowed(canvas_private.media_jobs)') IS NOT NULL,
      to_regprocedure('${attestSource}') IS NOT NULL`)).toBe('t|t|t')
  })

  it('13000: missing instance_nodes TRIGGER rolls back the runtime, owner transfers and ledger', () => {
    throughWorker()
    apply('12000_canvas_workspace_scope')
    db('ALTER TABLE public.instance_nodes OWNER TO auditor')
    expect(() => apply(screen)).toThrow(/42501:.*permission denied for table instance_nodes/)
    expect(db(`SELECT to_regrole('screen_turn_runtime') IS NULL, to_regnamespace('screen_turn_private') IS NULL,
      to_regprocedure('${writeScreen}') IS NULL`)).toBe('t|t|t')
  })

  it('14600: Storage TRIGGER can install a trigger but cannot install a policy on a managed-owner table', () => {
    throughLibrary()
    db(`CREATE ROLE fixture_storage_owner;
      ALTER TABLE storage.objects OWNER TO fixture_storage_owner;
      GRANT SELECT ON storage.objects TO postgres WITH GRANT OPTION;
      GRANT TRIGGER ON storage.objects TO postgres;`)
    expect(executor(`SELECT relowner::regrole,pg_has_role(current_user,relowner,'USAGE'),
      has_table_privilege(current_user,oid,'TRIGGER') FROM pg_class WHERE oid='storage.objects'::regclass`))
      .toBe('fixture_storage_owner|f|t')
    executor(`BEGIN;
      CREATE FUNCTION canvas_private.trigger_probe() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
      CREATE TRIGGER fixture_probe AFTER DELETE ON storage.objects FOR EACH ROW EXECUTE FUNCTION canvas_private.trigger_probe();
      ROLLBACK;`)
    expect(() => apply(roles)).toThrow(/42501:.*must be owner of table objects/)
    expect(db(`SELECT to_regrole('canvas_media_worker') IS NULL, to_regrole('canvas_source_attester') IS NULL,
      to_regprocedure('canvas_private.worker_can_read(text,text,uuid)') IS NULL,
      has_function_privilege('service_role','${claim}','EXECUTE'),has_function_privilege('service_role','${attestSource}','EXECUTE')`))
      .toBe('t|t|t|f|f')
  })

  it('preserves non-superuser deployment, narrow runtime ACLs and attestation after the source lookup upgrade', () => {
    throughLibrary()
    expect(owner(visible)).toBe(reader)
    expect(owner(writeScreen)).toBe(runtime)
    for (const fn of [attestSource, claim]) {
      expect(owner(fn)).toBe('postgres')
      expectExecute(fn, []) // Remains closed even if deployment stops before 14600.
    }
    for (const file of [roles, '23000_canvas_assistant_navigation_scope', bindings]) apply(file)
    executor(migration('20261215004000_canvas_source_confirmation_lookup.sql'))
    expect(owner(writeScreen)).toBe(runtime) // CREATE OR REPLACE must preserve this owner.
    for (const fn of [visible, 'canvas_private.visible_command_base(uuid,uuid,int)', 'canvas_private.revision_visible(uuid,uuid,int)']) {
      expect(owner(fn)).toBe(reader)
      expectExecute(fn, [reader])
    }
    expectExecute(writeScreen, ['authenticated', reader, runtime])
    expectExecute('canvas_private.execute_command(uuid,uuid,jsonb,uuid,int)', [runtime])
    expectExecute(attestSource, [attester])
    expectExecute(attestBindings, [attester])
    for (const sig of ['claim()', 'probe(uuid,uuid,int,boolean,boolean,jsonb,boolean)', 'begin_window(uuid,uuid,int,int,boolean)',
      'complete(uuid,uuid,uuid,text,text)', 'halt(uuid,uuid,text)']) expectExecute(`public.canvas_media_${sig}`, [mediaWorker])

    for (const role of [reader, runtime, attester, mediaWorker]) {
      const inheritsActor = role === reader || role === runtime
      const row = db(`SELECT row_to_json(s) FROM (SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolinherit,
        EXISTS (SELECT FROM pg_class WHERE relowner=r.oid AND relkind IN ('r','p')) AS owns_tables,
        has_schema_privilege(oid,'public','CREATE') OR has_schema_privilege(oid,'canvas_private','CREATE') AS can_create,
        EXISTS (SELECT FROM pg_roles client WHERE client.rolname IN ('anon','authenticated','service_role')
          AND pg_has_role(client.oid,r.oid,'MEMBER')) AS granted_to_client,
        pg_has_role(oid,'authenticated','USAGE') AS inherits_actor, pg_has_role('authenticator',oid,'SET') AS jwt_switchable
        FROM pg_roles r WHERE rolname='${role}') s`)
      expect(JSON.parse(row)).toEqual({ rolname: role, rolcanlogin: false, rolsuper: false, rolbypassrls: false,
        rolcreaterole: false, owns_tables: false, can_create: false, granted_to_client: false,
        rolinherit: inheritsActor, inherits_actor: inheritsActor, jwt_switchable: !inheritsActor })
    }
    expect(db(`SELECT tgname FROM pg_trigger WHERE tgenabled='O' AND NOT tgisinternal AND
      (tgrelid,tgname) IN (('storage.objects'::regclass,'canvas_retire_source'), ('canvas_private.media_windows'::regclass,'guard_canvas_window'),
        ('instance_nodes'::regclass,'canvas_node_birth_clock'), ('instance_nodes'::regclass,'canvas_node_run_clock'),
        ('instance_logs'::regclass,'screen_assistant_generic_node')) ORDER BY tgname`).split('\n'))
      .toEqual(['canvas_node_birth_clock', 'canvas_node_run_clock', 'canvas_retire_source', 'guard_canvas_window', 'screen_assistant_generic_node'])

    // Use real SQL role switching, not HTTP, JWT signing, or the bootstrap user.
    expect(call(mediaWorker, `SELECT ${claim} IS NULL`)).toBe('t')
    expect(() => call(attester, `SELECT ${claim}`)).toThrow(/42501:.*permission denied for function canvas_media_claim/)
    expect(() => call(mediaWorker, 'SELECT * FROM canvas_private.media_jobs')).toThrow(/42501:.*permission denied for table media_jobs/)
    const asset = uuid(742), object = uuid(743), digest = 'ac'.repeat(32), key = `${site}/${asset}/${digest}.mp4`
    executor(`INSERT INTO canvas_site_features VALUES ('${site}',true,true,true);
      INSERT INTO assets VALUES ('${asset}','${site}','${ids.owner}','Scene',false,'canvas-sources/${key}','video/mp4',120);
      INSERT INTO storage.objects VALUES ('${object}','canvas-sources','${key}','{"size":120,"mimetype":"video/mp4"}','v1','${ids.owner}');`)
    const attest = (actor: string) => `SELECT public.canvas_attest_source('${actor}','${site}','${asset}','${digest}','video/mp4',120,'${object}','v1')`
    const prepare = `SELECT public.canvas_source_generation('${site}','${asset}')`
    const finalize = `SELECT public.canvas_verify_source('${site}','${asset}','${object}','v1')`
    expect(call(attester, attest(ids.owner))).toBe('f')
    expect(call('authenticated', `SET request.jwt.claim.sub='${ids.owner}'; ${prepare}`, ids.collaborator)).toBe('')
    expect(JSON.parse(call('authenticated', prepare))).toEqual({id:object,version:'v1'})
    expect(call(attester, attest(ids.collaborator))).toBe('f')
    expect(call(attester, attest(ids.owner))).toBe('t')
    expect(() => call(attester, finalize)).toThrow(/42501/)
    expect(call('authenticated', finalize, ids.collaborator)).toBe('f')
    expect(call('authenticated', finalize)).toBe('t')
    expect(() => call('service_role', attest(ids.owner))).toThrow(/42501:.*permission denied for function canvas_attest_source/)
    expect(call(mediaWorker, 'SELECT count(*) FROM storage.objects')).toBe('0') // No live lease.
  })

  it('25000: inherited reader rights without SET do not suffice; the old command path survives rollback', () => {
    throughLibrary()
    apply(roles)
    apply('23000_canvas_assistant_navigation_scope')
    executor('REVOKE SET OPTION FOR canvas_source_reader FROM postgres GRANTED BY postgres')
    expect(executor(`SELECT pg_has_role(current_user,'canvas_source_reader','USAGE'),pg_has_role(current_user,'canvas_source_reader','SET')`))
      .toBe('t|f')
    expect(() => apply(bindings)).toThrow(/42501:.*must be able to SET ROLE "canvas_source_reader"/)
    expect(db(`SELECT to_regclass('canvas_private.binding_prepares') IS NULL, to_regprocedure('${attestBindings}') IS NULL,
      to_regprocedure('canvas_private.apply_command(uuid,jsonb)') IS NOT NULL,
      NOT has_schema_privilege('canvas_source_reader','canvas_private','CREATE')`)).toBe('t|t|t|t')
  })
})
