/** @jest-environment node */
import { actorSql, isolatedPostgres, migration, postgresAvailable, uuid } from '../security/isolated-postgres'
import { installMembershipSetsFixture } from './membership-sets-fixture'
import { robotActors as a, robotRows as r } from './read-rls-postgres-fixture'

if (process.env.REQUIRE_REAL_POSTGRES === '1' && !postgresAvailable) throw Error('Socket-only PostgreSQL required')
;(postgresAvailable ? describe : describe.skip)('Instance sharing and mention delivery, disposable PostgreSQL', () => {
  const pg = isolatedPostgres(), log = uuid(911)
  const roster = (i = r.hidden) => `SELECT * FROM public.list_instance_access_members('${i}')`
  const change = (grant: boolean, u = a.assigned, i = r.hidden) => `SELECT public.set_instance_member_access('${i}','${u}',${grant})`
  const notify = (grant: boolean, u = a.assigned, l = log, i = r.hidden) =>
    `SELECT public.notify_instance_mention('${i}','${l}','${u}',${grant})`
  const visible = (user = a.assigned, table = 'remote_instances', id = r.hidden) =>
    pg.call(`SELECT count(*) FROM public.${table} WHERE id='${id}'`,user)
  const revision = () => +pg.db(`SELECT instance_access_revision FROM site_members WHERE user_id='${a.assigned}'`)
  beforeAll(() => {
    pg.start(); installMembershipSetsFixture(pg.db)
    pg.db(migration('20261126201001_bound_robot_membership_sets.sql'))
    pg.db(`ALTER TABLE site_members ADD name text, ADD email text DEFAULT 'Member', ADD blocked_screens text[] DEFAULT '{}',
      ADD license_suspended boolean DEFAULT false;
      UPDATE site_members SET name='A. (Lee)+' WHERE user_id='${a.assigned}';
      ALTER TABLE remote_instances ADD is_archived boolean DEFAULT false;
      ALTER TABLE instance_logs ADD user_id uuid, ADD log_type text, ADD message text;
      CREATE TABLE profiles(id uuid PRIMARY KEY,name text,email text);
      CREATE TABLE notifications(title text,message text,type text CHECK(type IN ('info','warning','error','success')),
        is_read boolean, action_url text, related_entity_type text, related_entity_id uuid, site_id uuid, user_id uuid);
      CREATE TABLE site_secrets(id uuid PRIMARY KEY,site_id uuid,instance_id uuid);
      ALTER TABLE site_secrets ENABLE ROW LEVEL SECURITY; GRANT SELECT ON site_secrets TO authenticated;
      CREATE POLICY historical_guard ON site_secrets USING(instance_id IS NULL OR EXISTS(SELECT FROM remote_instances r
        WHERE r.id=instance_id AND r.site_id=site_secrets.site_id));
      INSERT INTO site_secrets VALUES ('${uuid(921)}','${a.site}','${r.hidden}'),('${uuid(922)}','${a.site}',NULL);
      -- An independent restrictive policy stands in for procurement or future domain guards.
      CREATE POLICY private_instance ON remote_instances AS RESTRICTIVE TO authenticated USING
        (id <> '${r.unknown}' OR auth.uid()='${a.owner}');
      CREATE SCHEMA location_acl_private;
      CREATE FUNCTION public.location_acl_assert_unscoped_rpc() RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
      CREATE FUNCTION location_acl_private.original_4379393(uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT 'true'::jsonb $$;
      CREATE FUNCTION public.cancel_quiescent_instance_plan(p_plan_id uuid,p_instance_id uuid)
        RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public,pg_temp
        AS $$BEGIN PERFORM public.location_acl_assert_unscoped_rpc(); RETURN location_acl_private.original_4379393($1,$2); END$$;`)
    pg.db(migration('20261123233000_workspace_screen_scope.sql'))
    pg.db(migration('20261130210000_instance_member_access.sql'))
    pg.db(`ALTER TABLE instance_logs ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
      ADD COLUMN IF NOT EXISTS details jsonb;`)
    pg.db(migration('20261215225900_robot_dashboard_summaries.sql'))
    for (const fn of ['set_instance_member_access(uuid,uuid,boolean)', 'notify_instance_mention(uuid,uuid,uuid,boolean)']) {
      expect(pg.db(`SELECT has_function_privilege('authenticated','public.${fn}','EXECUTE')`)).toBe('f')
      // Exercise post-activation behavior only in this disposable test cluster.
      pg.db(`GRANT EXECUTE ON FUNCTION public.${fn} TO authenticated`)
    }
    pg.db(`CREATE POLICY acl_fixture_own_revision ON site_members FOR UPDATE TO authenticated USING (user_id=auth.uid());
      GRANT UPDATE(instance_access_revision) ON site_members TO authenticated;`)
    pg.call(`INSERT INTO instance_logs(id,site_id,instance_id,user_id,log_type,message) VALUES
      ('${log}','${a.site}','${r.hidden}','${a.owner}','user_action','Please review @A. (Lee)+!')`)
  }, 40_000)
  afterAll(pg.stop)
  beforeEach(() => pg.db(`DELETE FROM instance_acl.receipts; DELETE FROM instance_acl.grants; DELETE FROM notifications;`))

  it('shows dashboard previews only during a valid instance sharing grant', () => {
    const read = (site = a.site) => pg.call(`SELECT user_message->>'message' FROM public.get_robot_dashboard_summaries(
      '${site}', ARRAY['${r.hidden}']::uuid[], p_include_messages => true)`, a.assigned)
    expect(read()).toBe('')
    pg.call(change(true), a.admin)
    expect(read()).toBe('Please review @A. (Lee)+!')
    expect(read(uuid(9999))).toBe('')
    pg.call(change(false), a.admin)
    expect(read()).toBe('')
  })

  it('projects eligible people without bypassing membership, location, screen, parent RLS, or actor identity', () => {
    const rows = pg.call(roster()); expect(rows).toContain(`${a.assigned}|A. (Lee)+|f|f|t`)
    expect(rows).toContain(`${a.owner}|Site owner|t|f|t`)
    for (const denied of [a.locationRestricted,a.disabled,a.inactive,a.pending,a.foreign]) expect(rows).not.toContain(denied)
    expect(pg.call(roster(r.unknown))).not.toContain(a.assigned)
    expect(() => pg.call(roster(r.blocked))).toThrow(/denied/)
    expect(() => pg.call(roster(),a.assigned)).toThrow(/denied/)
    expect(() => pg.call(roster(),a.foreign)).toThrow(/denied/)
    expect(() => pg.call(roster(),a.owner,'anon')).toThrow(/permission denied/)
    expect(() => pg.call('SELECT * FROM instance_acl.recipient(NULL,NULL,NULL)')).toThrow(/permission denied/)
    expect(() => pg.call('INSERT INTO instance_acl.grants VALUES(NULL,NULL,NULL,NULL)')).toThrow(/permission denied/)
    expect(() => pg.call(`SELECT instance_acl.candidate_visible('${r.hidden}','${a.site}')`)).toThrow(/permission denied/)
    expect(pg.call(`SET request.jwt.claims='{"sub":"${a.assigned}","role":"authenticated","instance_acl_candidate_id":"${r.hidden}"}';
      SELECT count(*) FROM remote_instances WHERE id='${r.hidden}'`,a.assigned)).toBe('0')
    expect(pg.call(`${roster()}; SELECT auth.uid()`).split('\n').pop()).toBe(a.owner)
    expect(pg.db(`BEGIN; UPDATE site_members SET blocked_screens=ARRAY['aiWorkspace'] WHERE user_id='${a.assigned}';
      ${actorSql(roster())}; ROLLBACK;`)).not.toContain(a.assigned)
  })

  it('requires site manager even for an instance author, and changes only assigned read visibility', () => {
    expect(() => pg.call(change(true,a.marketing,r.own),a.assigned)).toThrow(/denied/)
    for(const target of [a.foreign,a.disabled,a.pending,a.locationRestricted]) expect(() => pg.call(change(true,target))).toThrow(/unavailable/)
    expect(() => pg.call(change(true,a.assigned,r.unknown))).toThrow(/unavailable/)
    const before = revision(); expect(visible()).toBe('0'); pg.call(change(true),a.admin); pg.call(change(true))
    expect(revision()).toBe(before+1); expect(visible()).toBe('1')
    expect(() => pg.call(`UPDATE site_members SET instance_access_revision=0 WHERE user_id='${a.assigned}'`,a.assigned)).toThrow(/server managed/)
    expect(visible(a.assigned,'instance_logs',log)).toBe('1')
    expect(visible(a.assigned,'site_secrets',uuid(921))).toBe('0'); expect(visible(a.assigned,'site_secrets',uuid(922))).toBe('1')
    expect(pg.call(`UPDATE remote_instances SET payload='x' WHERE id='${r.hidden}' RETURNING id`,a.assigned)).toBe('')
    expect(pg.call(`UPDATE instance_logs SET payload='x' WHERE id='${log}' RETURNING id`,a.assigned)).toBe('')
    expect(() => pg.call(`INSERT INTO instance_logs(id,site_id,instance_id) VALUES ('${uuid(999)}','${a.site}','${r.hidden}')`,a.assigned)).toThrow(/row-level security/)
    expect(() => pg.call(change(false),a.assigned)).toThrow(/denied/)
    pg.call(change(false),a.coOwner); expect(visible()).toBe('0'); expect(revision()).toBe(before+2)
  })

  it('rechecks membership and screen restrictions on each shared read, including dormant grant revocation', () => {
    pg.call(change(true))
    expect(pg.db(`BEGIN; UPDATE remote_instances SET is_archived=true WHERE id='${r.hidden}';
      ${actorSql(`SELECT count(*) FROM remote_instances WHERE id='${r.hidden}'`,a.assigned)}; ROLLBACK;`)).toBe('0')
    for(const mutation of ["status='pending'",'manually_disabled=true','license_suspended=true',"blocked_screens=ARRAY['aiWorkspace']"]) {
      const result=pg.db(`BEGIN; UPDATE site_members SET ${mutation} WHERE user_id='${a.assigned}';
        ${actorSql(`SELECT count(*) FROM remote_instances WHERE id='${r.hidden}'`,a.assigned)}; ROLLBACK;`)
      expect(result).toBe('0')
    }
    pg.db(`BEGIN; UPDATE site_members SET manually_disabled=true WHERE user_id='${a.assigned}';
      ${actorSql(change(false))}; RESET ROLE; UPDATE site_members SET manually_disabled=false WHERE user_id='${a.assigned}'; COMMIT;`)
    expect(visible()).toBe('0')
  })

  it('binds to a visible, actor-attributed immutable user message, literal name, and authorized target', () => {
    expect(() => pg.call(notify(false))).toThrow(/lacks access/)
    expect(() => pg.call(notify(true),a.admin)).toThrow(/message unavailable/)
    expect(() => pg.call(notify(true,a.assigned,log,r.own))).toThrow(/message unavailable/)
    expect(() => pg.call(notify(false,a.coOwner))).toThrow(/does not contain/)
    expect(() => pg.call(`UPDATE instance_logs SET user_id='${a.admin}' WHERE id='${log}'`)).toThrow(/immutable/)
    for (const [id,text] of [[912,'@Az Leeeee'],[913,'prefix@A. (Lee)+'],[914,'@A. (Lee)+suffix']] as const) {
      pg.call(`INSERT INTO instance_logs(id,instance_id,site_id,user_id,log_type,message) VALUES
        ('${uuid(id)}','${r.hidden}','${a.site}','${a.owner}','user_action','${text}')`)
      expect(() => pg.call(notify(true,a.assigned,uuid(id)))).toThrow(/does not contain/)
    }
    expect(pg.db('SELECT count(*) FROM notifications')).toBe('0'); expect(visible()).toBe('0')
  })

  it('does not pass share-only users to legacy privileged mutation implementations', () => {
    pg.call(change(true)); const cancel=`SELECT public.cancel_quiescent_instance_plan('${uuid(999)}','${r.hidden}')`
    expect(() => pg.call(cancel,a.assigned)).toThrow(/mutation denied/)
    expect(pg.call(cancel)).toBe('true')
    expect(() => pg.call(`SELECT * FROM instance_acl.assert_original_parent('${r.hidden}')`,a.assigned)).toThrow(/permission denied/)
    // Promoting a shared collaborator to admin does not turn a read-only grant
    // into a delegation right while their assigned-only restriction is retained.
    expect(() => pg.db(`BEGIN; UPDATE site_members SET role='admin' WHERE user_id='${a.assigned}';
      ${actorSql(change(true,a.marketing),a.assigned)}; ROLLBACK;`)).toThrow(/access denied/)
  })

  it('rejects hidden, anonymous and archived origins; supports non-manager mentions without extension', () => {
    expect(() => pg.db(`BEGIN; UPDATE remote_instances SET is_archived=true WHERE id='${r.hidden}';
      ${actorSql(roster())}; ROLLBACK;`)).toThrow(/access denied/)
    expect(() => pg.db(`SET ROLE authenticated; SET request.jwt.claims='{"sub":"${a.owner}","role":"authenticated","is_anonymous":true}'; ${roster()}`))
      .toThrow(/access denied/)
    pg.call(`INSERT INTO instance_logs(id,instance_id,site_id,user_id,log_type,message) VALUES
      ('${uuid(919)}','${r.hidden}','${a.site}','${a.collaborator}','user_action','@Member')`,a.collaborator)
    pg.call(notify(false,a.marketing,uuid(919)),a.collaborator)
    expect(pg.db('SELECT user_id FROM notifications')).toBe(a.marketing)
  })

  it('does not roll forward a grant or receipt when the actual inbox insert fails', () => {
    const before=revision()
    pg.db(`ALTER TABLE notifications ADD CONSTRAINT denied_delivery CHECK(user_id<>'${a.assigned}');`)
    try {
      expect(() => pg.call(notify(true))).toThrow(/denied_delivery/)
      expect(visible()).toBe('0'); expect(revision()).toBe(before)
      expect(pg.db('SELECT count(*) FROM instance_acl.receipts')).toBe('0')
    } finally { pg.db('ALTER TABLE notifications DROP CONSTRAINT denied_delivery') }
  })

  it('delivers once under concurrent requests; replay cannot regrant, even after inbox deletion', async () => {
    const before=revision(); await Promise.all([pg.concurrent(actorSql(notify(true))),pg.concurrent(actorSql(notify(true)))])
    expect(revision()).toBe(before+1); expect(pg.db(`SELECT site_id,user_id,action_url,type FROM notifications`))
      .toBe(`${a.site}|${a.assigned}|/robots?instance=${r.hidden}|info`)
    pg.call(change(false)); pg.db('DELETE FROM notifications'); pg.call(notify(true)); expect(visible()).toBe('0')
    expect(pg.db('SELECT count(*) FROM notifications')).toBe('0')
  })
})
