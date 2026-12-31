/** @jest-environment node */
import { actorSql, isolatedPostgres, migration, postgresAvailable, uuid } from '../security/isolated-postgres'
import { installMembershipSetsFixture } from './membership-sets-fixture'
import { robotActors as a, robotRows as r } from './read-rls-postgres-fixture'

const policy = migration('20261231230000_robot_single_instance_reads.sql')
const index = migration('20261231230001_robot_history_cursor_index.sql')
const hint = (value: string) => `SET request.headers='${JSON.stringify({ 'x-robot-instance': value })}';`
const select = `SELECT id FROM instance_logs ORDER BY id; SELECT id FROM requirement_status ORDER BY id;`
if (!postgresAvailable && process.env.REQUIRE_REAL_POSTGRES === '1') throw Error('Local PostgreSQL required')

;(postgresAvailable ? describe : describe.skip)('single-instance statement checks', () => {
  const pg = isolatedPostgres()
  const actors = [a.owner,a.admin,a.assigned,a.unlicensed,a.foreign,a.locationRestricted,a.inactive,a.collaborator]
  let before: string[]
  beforeAll(() => {
    pg.start()
    installMembershipSetsFixture(pg.db)
    pg.db(migration('20261126201001_bound_robot_membership_sets.sql'))
    pg.db(`ALTER TABLE instance_logs ADD tool_name text, ADD tool_result jsonb, ADD created_at timestamptz DEFAULT now(),
      ADD log_type text DEFAULT 'tool_result', ADD level text, ADD message text, ADD details jsonb DEFAULT '{}',
      ADD tool_call_id text, ADD tool_args jsonb, ADD is_error boolean, ADD duration_ms integer, ADD screenshot_base64 text,
      ADD parent_log_id uuid, ADD user_id uuid, ADD trusted_user_action boolean DEFAULT false;
      CREATE TABLE requirement_status AS SELECT id,site_id,instance_id FROM instance_logs;
      ALTER TABLE requirement_status ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON requirement_status TO authenticated,anon;
      CREATE POLICY allowed ON requirement_status FOR SELECT TO authenticated USING (true);
      CREATE POLICY instance_ownership_select ON requirement_status AS RESTRICTIVE FOR SELECT TO authenticated USING (
        (instance_id IS NULL OR EXISTS (SELECT 1 FROM remote_instances parent
          WHERE parent.id=requirement_status.instance_id AND parent.site_id=requirement_status.site_id))
        AND user_can(site_id,'select') IS TRUE);
      -- Independent child guard and observable per-statement call counts.
      CREATE FUNCTION procurement_workflow_rls_read(uuid,uuid) RETURNS boolean LANGUAGE plpgsql AS $$
        BEGIN RETURN $2 <> '${r.created}'::uuid; END $$;
      CREATE POLICY procurement_workflow_read_guard ON instance_logs AS RESTRICTIVE FOR SELECT TO authenticated
        USING (procurement_workflow_rls_read(site_id,instance_id));`)
    for (const name of ['20261215234500_instance_log_history', '20261215234501_instance_log_file_receipts',
      '20261222020000_requirement_activity_history']) pg.db(migration(`${name}.sql`))
    before = actors.map(actor => pg.call(select, actor))
    expect(pg.call('SELECT id FROM instance_logs ORDER BY id', a.assigned)).toBe(uuid(600))
    expect(pg.call(select, a.owner, 'anon')).toBe('')
    pg.db(policy)
    pg.db(index)
  }, 30000)
  afterAll(pg.stop)

  it('rejects catalog drift and leaves policies untouched', () => {
    expect(() => pg.db(`BEGIN; ALTER POLICY procurement_workflow_read_guard ON instance_logs USING(false);
      ${policy.replace('BEGIN;', '')}`)).toThrow(/Unexpected Robots policy/)
  })

  it('preserves exact visible IDs with absent, invalid, foreign, hidden and mixed-instance hints', () => {
    for (const [i, actor] of actors.entries()) {
      for (const prefix of ['', hint('not-a-uuid'), hint(r.own), hint(r.hidden), hint(r.crossSite), hint(r.created)]) {
        expect(pg.call(prefix + select, actor)).toBe(before[i])
      }
    }
    expect(pg.call(hint(r.own) + select, a.owner, 'anon')).toBe('')
    expect(pg.db(`BEGIN; ${actorSql(hint(r.own) + `SELECT count(*) FROM instance_logs WHERE instance_id='${r.own}';`,a.assigned)}
      RESET ROLE; UPDATE remote_instances SET blocked=true WHERE id='${r.own}';
      SET ROLE authenticated; SELECT count(*) FROM instance_logs WHERE instance_id='${r.own}'; ROLLBACK;`)).toBe('1\n0')
  }, 30000)

  it('checks procurement once for a long chat and serves the ordered page with the cursor index', () => {
    const url = `/api/robots/instance/${r.own}/cloud-files/${uuid(880)}?version=1&format=zip`
    const result = JSON.stringify({ instance_id: r.own, file_id: uuid(880), version: 1, archive_url: url })
    pg.db(`INSERT INTO instance_logs(id,instance_id,site_id,created_at,tool_name,tool_result)
      SELECT gen_random_uuid(),'${r.own}','${a.site}',now()-i*interval '1 second','deliver_file','${result}'::jsonb
      FROM generate_series(1,1902) g(i);
      INSERT INTO requirement_status SELECT gen_random_uuid(),'${a.site}'::uuid,'${r.own}'::uuid FROM generate_series(1,621);
      ANALYZE instance_logs; ANALYZE requirement_status;`)
    const where = `WHERE instance_id='${r.own}' AND site_id='${a.site}'`
    const history = `SELECT id FROM instance_log_history ${where} ORDER BY created_at DESC,id DESC LIMIT 100`
    const calls = (query: string, prefix = hint(r.own)) => pg.db(`BEGIN; SET LOCAL track_functions='all';
      ${actorSql(prefix + `SELECT count(*) FROM (${query}) rows;`, a.assigned)} RESET ROLE;
      SELECT calls FROM pg_stat_xact_user_functions WHERE funcname='procurement_workflow_rls_read'; ROLLBACK;`)
    expect(Number(calls(history, '').split('\n')[1])).toBeGreaterThanOrEqual(100)
    expect(calls(history)).toBe('100\n1')
    expect(calls(`SELECT id FROM instance_log_file_receipts ${where}`)).toBe('1902\n1')
    // The fixture has two same-site rows, including a log blocked only by log-specific policy.
    expect(pg.call(hint(r.own) + `SELECT count(*) FROM requirement_status ${where}`, a.assigned)).toBe('623')
    const plan = pg.call(hint(r.own) + `EXPLAIN (ANALYZE, COSTS OFF) ${history}`, a.assigned)
    expect(plan).toContain('idx_instance_logs_history_cursor')
    expect(plan).toContain('InitPlan')
  })
})