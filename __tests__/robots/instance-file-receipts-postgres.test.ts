/** @jest-environment node */
import { actorSql, isolatedPostgres, migration, postgresAvailable, uuid } from '../security/isolated-postgres'
import { installRobotReadFixture, robotActors as a, robotRows as r } from './read-rls-postgres-fixture'

if (process.env.REQUIRE_REAL_POSTGRES === '1' && !postgresAvailable) throw new Error('Local PostgreSQL is required')
;(postgresAvailable ? describe : describe.skip)('compact instance file receipts under caller RLS', () => {
  const pg = isolatedPostgres()
  const view = 'public.instance_log_file_receipts'
  const url = `/api/robots/instance/${r.own}/cloud-files/${uuid(880)}?version=2&format=zip`
  const receipt = { instance_id: r.own, file_id: uuid(880), version: 2, name: 'note.txt', archive_url: url }
  const raw = (value: unknown) => `'${JSON.stringify(value)}'::jsonb`
  beforeAll(() => {
    pg.start()
    installRobotReadFixture(pg.db)
    pg.db(`ALTER TABLE instance_logs ADD tool_name text, ADD tool_result jsonb, ADD created_at timestamptz DEFAULT now(),
      ADD log_type text DEFAULT 'tool_result', ADD level text, ADD message text, ADD details jsonb DEFAULT '{}',
      ADD tool_call_id text, ADD tool_args jsonb, ADD is_error boolean, ADD duration_ms integer, ADD screenshot_base64 text,
      ADD parent_log_id uuid, ADD user_id uuid, ADD trusted_user_action boolean DEFAULT false;`)
    pg.db(migration('20261215234500_instance_log_history.sql'))
    pg.db(migration('20261215234501_instance_log_file_receipts.sql'))
    pg.db(`UPDATE instance_logs SET tool_name='write_cloud_file', tool_result=${raw({ ...receipt, content: 'not for the file list' })}
      WHERE id IN ('${uuid(600)}','${uuid(610)}');
      UPDATE instance_logs SET tool_name='deliver_file', tool_result=${raw({ ...receipt, instance_id: r.hidden })}
      WHERE id='${uuid(602)}';`)
  }, 30_000)
  afterAll(pg.stop)

  it('projects only compact receipt fields and preserves log and parent visibility', () => {
    expect(JSON.parse(pg.call(`SELECT jsonb_agg(to_jsonb(x)) FROM ${view} x`, a.assigned))).toEqual([
      { ...receipt, site_id: a.site, id: uuid(600), created_at: expect.any(String), download_url: null },
    ])
    expect(() => pg.call(`SELECT * FROM ${view}`, a.owner, 'anon')).toThrow(/permission denied/)
    expect(pg.call(`SELECT count(*) FROM ${view}`, a.foreign)).toBe('0')
  })

  it.each([
    `details='{"private_arguments":true}'`, `tool_args='{"private_arguments":true}'`,
    `tool_args='{"action":"call","tool_origin":"provider"}'`, `is_error=true`, `log_type='user_action'`,
    `tool_result=jsonb_set(tool_result,'{output,private_arguments}','true')`,
  ])('never republishes a suppressed file receipt after reload (%s)', change => {
    const wrapped = { output: { name: 'deliver_file', result: receipt } }
    const read = `SELECT count(*) FROM ${view} WHERE id='${uuid(600)}'`
    expect(pg.db(`BEGIN; UPDATE instance_logs SET tool_name='tools',tool_result=${raw(wrapped)} WHERE id='${uuid(600)}';
      ${actorSql(read, a.assigned)}; RESET ROLE;
      UPDATE instance_logs SET ${change} WHERE id='${uuid(600)}'; ${actorSql(read, a.assigned)}; ROLLBACK;`)).toBe('1\n0')
  })

  it.each([
    ['write_cloud_file', { ...receipt, archive_url: 'https://example.invalid/file' }, 0],
    ['write_cloud_file', { ...receipt, archive_url: url.replace('version=2', 'version=1') }, 0],
    ['write_cloud_file', { ...receipt, archive_url: url + '&other=data' }, 0],
    ['tools', { output: { name: 'deliver_file', result: { data: receipt } } }, 1],
    ['tools', { output: { name: 'read_cloud_file', data: receipt } }, 0],
    ['tools', { output: receipt }, 0],
    ['tools', { error: 'failed', output: { name: 'deliver_file', data: receipt } }, 0],
    ['deliver_file', { output: { ...receipt, saved: false } }, 0],
    ['write_cloud_file', { ...receipt, instance_id: r.hidden }, 0],
    ['write_cloud_file', { ...receipt, version: 1e20 }, 0],
    ['write_cloud_file', { args: receipt }, 0],
  ] as const)('only traverses valid successful %s envelopes (%#)', (tool, output, expected) => {
    expect(pg.call(`SELECT count(*) FROM instance_history_private.file_receipt('${tool}','${r.own}',${raw(output)})`, a.assigned)).toBe(String(expected))
  })

  it('runs the full privacy classifier for receipts, not for unrelated tools in the same instance', () => {
    const sql = `BEGIN; SET LOCAL track_functions='pl';
      INSERT INTO instance_logs(id,site_id,instance_id,tool_name,tool_result) SELECT gen_random_uuid(),
        '${a.site}','${r.own}','tools','{"output":{"name":"read_file"}}'::jsonb FROM generate_series(1,50);
      ${actorSql(`SELECT count(*) FROM ${view} WHERE instance_id='${r.own}'`, a.assigned)};
      RESET ROLE; SELECT calls FROM pg_stat_xact_user_functions
        WHERE schemaname='instance_history_private' AND funcname='tool_details'; ROLLBACK;`
    expect(pg.db(sql)).toBe('1\n1')
  })
})