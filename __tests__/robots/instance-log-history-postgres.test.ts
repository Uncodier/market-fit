/** @jest-environment node */
import { actorSql, isolatedPostgres, migration, postgresAvailable, uuid } from '../security/isolated-postgres'
import { installMembershipSetsFixture } from './membership-sets-fixture'
import { robotActors as a, robotRows as r } from './read-rls-postgres-fixture'

const view = 'public.instance_log_history'
const base = 'public.instance_logs'
const columns = ['id','instance_id','site_id','user_id','trusted_user_action','log_type','level','message',
  'details','tool_name','parent_log_id','created_at','details_deferred']
if (!postgresAvailable && process.env.REQUIRE_REAL_POSTGRES === '1') throw new Error('Socket-only PostgreSQL required')

;(postgresAvailable ? describe : describe.skip)('Lazy instance history, real PostgreSQL', () => {
  const pg = isolatedPostgres()
  const ids = (table: string) => `SELECT id FROM ${table} ORDER BY id`
  const fields = (type: string, name: string | null, details: object = {}, args: unknown = {}, result: unknown = {}, message = '') => ({
    log_type: type, tool_name: name, details, tool_args: args, tool_result: result, message,
  })
  const project = (row: ReturnType<typeof fields>, extra = '') => JSON.parse(pg.db(`BEGIN;
    INSERT INTO ${base}(id,site_id,instance_id,user_id,trusted_user_action,log_type,tool_name,details,tool_args,tool_result,message)
    SELECT '${uuid(990)}','${a.site}','${r.own}','${a.assigned}',true,
      i.log_type,i.tool_name,i.details,i.tool_args,i.tool_result,i.message
      FROM jsonb_to_record($row$${JSON.stringify(row)}$row$::jsonb)
      AS i(log_type text,tool_name text,details jsonb,tool_args jsonb,tool_result jsonb,message text);
    ${extra}
    ${actorSql(`SELECT to_jsonb(h) FROM ${view} h WHERE id='${uuid(990)}'`, a.assigned)}; ROLLBACK;`))

  beforeAll(() => {
    pg.start()
    installMembershipSetsFixture(pg.db)
    pg.db(migration('20261126201001_bound_robot_membership_sets.sql'))
    // The repository is not a full DB bootstrap. Overlay the canonical table's
    // log payload types/defaults on the real Robots role/ownership policy fixture.
    pg.db(`ALTER TABLE ${base} ADD COLUMN log_type text NOT NULL DEFAULT 'system',
      ADD COLUMN level text NOT NULL DEFAULT 'info', ADD COLUMN message text NOT NULL DEFAULT '',
      ADD COLUMN details jsonb DEFAULT '{}', ADD COLUMN tool_name text, ADD COLUMN tool_call_id text,
      ADD COLUMN tool_args jsonb DEFAULT '{}', ADD COLUMN tool_result jsonb DEFAULT '{}',
      ADD COLUMN is_error boolean DEFAULT false, ADD COLUMN duration_ms integer, ADD COLUMN screenshot_base64 text,
      ADD COLUMN parent_log_id uuid, ADD COLUMN user_id uuid, ADD COLUMN trusted_user_action boolean NOT NULL DEFAULT false,
      ADD COLUMN created_at timestamptz NOT NULL DEFAULT '2026-12-15 00:00:00Z';
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;`)
    pg.db(migration('20261215234500_instance_log_history.sql'))
    pg.db(migration('20261222020000_requirement_activity_history.sql'))
  }, 30_000)
  afterAll(pg.stop)

  it('preserves bounded requirement correlation without exposing execution payloads', () => {
    const details = { execution_mode: 'requirement', session_id: uuid(701), requirement_id: uuid(702),
      run_id: `agent-cron-${uuid(703)}`, execution_generation: 0 }
    const extra = `UPDATE ${base} SET tool_call_id='call_1' WHERE id='${uuid(990)}';`
    const log = project(fields('tool_result', 'tools', details, { args: 'private' }, { output: 'private' }), extra)
    expect(log.details).toMatchObject({ ...details, tool_call_id: 'call_1' })
    expect(log.details).not.toHaveProperty('output')
    expect(project(fields('tool_call','read',{ ...details, execution_mode: 'conversation' }),extra).details)
      .toEqual({ has_result: false, requirement_id: details.requirement_id })
    expect(project(fields('tool_call','read',{ execution_mode: 'requirement', session_id: 'bad', run_id: 'bad', execution_generation: {} }),
      `UPDATE ${base} SET tool_call_id=repeat('x',200);`).details).toEqual({ execution_mode: 'requirement', has_result: false })
  })

  it('exposes an invoker-scoped, authenticated-only read relation with no selectable raw tool columns', () => {
    expect(pg.db(`SELECT reloptions @> ARRAY['security_invoker=true'] FROM pg_class WHERE oid='${view}'::regclass`)).toBe('t')
    expect(pg.call(`SELECT column_name FROM information_schema.columns WHERE table_schema='public'
      AND table_name='instance_log_history' ORDER BY ordinal_position`, a.assigned).split('\n')).toEqual(columns)
    for (const column of ['tool_args', 'tool_result', 'screenshot_base64']) {
      expect(() => pg.call(`SELECT ${column} FROM ${view}`, a.owner)).toThrow(/does not exist/)
    }
    for (const role of ['anon', 'service_role']) expect(() => pg.call(ids(view), a.owner, role)).toThrow(/permission denied/)
    expect(() => pg.call(`UPDATE ${view} SET level='info' WHERE false`, a.owner)).toThrow(/permission denied|cannot update/)
    expect(() => pg.db(`BEGIN; REVOKE SELECT ON ${base} FROM authenticated;
      ${actorSql(`SELECT * FROM ${view}`)}; ROLLBACK;`)).toThrow(/permission denied for table instance_logs/)
    expect(pg.db(`SELECT bool_and(NOT prosecdef) FROM pg_proc WHERE pronamespace='instance_history_private'::regnamespace`)).toBe('t')
  })

  it('honors every existing parent/child row policy, including other instances in the same site', () => {
    for (const actor of [a.owner, a.admin, a.collaborator, a.assigned, a.foreign, a.inactive, a.unlicensed, a.locationRestricted]) {
      expect(pg.call(ids(view), actor)).toBe(pg.call(ids(base), actor))
    }
    expect(pg.call(ids(view), a.assigned)).toBe([uuid(600), uuid(601)].join('\n'))
    expect(pg.call(ids(view), a.foreign)).toBe(uuid(611))
    expect(pg.db(`BEGIN; UPDATE site_members SET status='inactive' WHERE user_id='${a.assigned}';
      ${actorSql(ids(view), a.assigned)}; ROLLBACK;`)).toBe('')
  })

  it('returns the same instance window and tie-breaking seek page across a 100-row boundary', () => {
    const stamp = '2026-12-15T00:00:00Z'
    const page = (table: string, before = '') => `SELECT id FROM ${table} WHERE site_id='${a.site}' AND instance_id='${r.own}'
      ${before} ORDER BY created_at DESC,id DESC LIMIT 100`
    const pages = pg.db(`BEGIN;
      INSERT INTO ${base}(id,site_id,instance_id,created_at) SELECT
        ('00000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,'${a.site}','${r.own}','${stamp}'
        FROM generate_series(1000,1102) AS i;
      ${actorSql(`SELECT jsonb_agg(id) FROM (${page(view)}) AS w;`, a.assigned)}
      SELECT jsonb_agg(id) FROM (${page(base)}) AS w;
      SELECT jsonb_agg(id) FROM (${page(view, `AND (created_at < '${stamp}' OR (created_at='${stamp}' AND id < '${uuid(1003)}'))`)}) AS w;
      ROLLBACK;`).split('\n').map(s => JSON.parse(s) as string[])
    expect(pages[0]).toEqual(pages[1])
    expect(pages[0]).toHaveLength(100)
    expect(pages[0][99]).toBe(uuid(1003))
    expect(pages[2]).toEqual([uuid(1002), uuid(1001), uuid(1000), uuid(600)])
  })

  it('only hydrates still-public tool executions visible under the same actor and instance', () => {
    const detail = 'public.instance_log_execution_details'
    const read = `SELECT jsonb_agg(tool_result ORDER BY id) FROM ${detail} WHERE site_id='${a.site}' AND instance_id='${r.own}'`
    const output = pg.db(`BEGIN;
      UPDATE ${base} SET log_type='tool_call', tool_name='read_file', tool_result='{"complete":true}';
      UPDATE ${base} SET log_type='user_action', tool_name=NULL, details='{"assistant_recovery":{"private":1}}' WHERE id='${uuid(601)}';
      ${actorSql(read, a.assigned)}; RESET ROLE;
      UPDATE ${base} SET tool_args='{"private_arguments":true}' WHERE id='${uuid(600)}';
      ${actorSql(`SELECT count(*) FROM ${detail}`, a.assigned)}; ROLLBACK;`)
    expect(output.split('\n')).toEqual(['[{"complete": true}]', '0'])
    expect(() => pg.call(`SELECT * FROM ${detail}`, a.owner, 'anon')).toThrow(/permission denied/)
  })

  it('keeps real message/feedback/attachment semantics; only checkpoint presence matters for a user action', () => {
    const details = { status: 'running', request_id: 'request', attachments: [{ name: 'notes.txt', url: '/file' }],
      context: { tasks: ['a'] }, user_feedback: { liked: true } }
    const row = fields('user_action', null, { ...details, assistant_recovery: { context: 'checkpoint'.repeat(35_000) } }, {}, {}, 'tools: action=list, name=unmarked prose')
    const projected = project(row)
    expect(projected).toMatchObject({ message: row.message, log_type: 'user_action', trusted_user_action: true,
      user_id: a.assigned, site_id: a.site, instance_id: r.own, details_deferred: false, details: { ...details, assistant_recovery: true } })
    expect(JSON.stringify(projected).length).toBeLessThan(1000)
    const answer = fields('agent_action', null, { ...details, response_type: 'assistant_response' }, {}, {}, 'Full answer. '.repeat(500))
    expect(project(answer)).toMatchObject({ message: answer.message, log_type: 'agent_action', details: answer.details, details_deferred: false })
    const reasoning = fields('thinking', null, { response_type: 'reasoning', tool_name: 'computer' }, {}, {}, 'A separate thought.')
    expect(project(reasoning)).toMatchObject({ message: reasoning.message, log_type: 'thinking', details: reasoning.details, details_deferred: false })
  })

  it.each([
    { tools: [{ account_label: 'private account' }] },
    { connector_next_cursor: 'private cursor' },
    { output: { tools: [{ connector_id: 'private account' }] } },
    { output: null },
  ])('denies raw detail hydration for a bare, wrapped or uninspectable catalog result %#', result => {
    const id = uuid(600)
    const read = `SELECT details->>'private_arguments' FROM ${view} WHERE id='${id}';
      SELECT count(*) FROM public.instance_log_execution_details WHERE id='${id}'`
    expect(pg.db(`BEGIN; UPDATE ${base} SET log_type='tool_result',tool_name='tools',tool_args='{"action":"list"}',
      tool_result=$json$${JSON.stringify(result)}$json$ WHERE id='${id}';
      ${actorSql(read, a.assigned)}; ROLLBACK;`)).toBe('true\n0')
  })

  it('still hydrates native-only catalog pages in both result shapes', () => {
    for (const native of [{ tools: [{ name: 'read_file' }] }, { output: { tools: [] } }]) {
      expect(pg.db(`BEGIN; UPDATE ${base} SET log_type='tool_result',tool_name='tools',tool_args='{"action":"list"}',
        tool_result=$json$${JSON.stringify(native)}$json$ WHERE id='${uuid(600)}';
        ${actorSql(`SELECT count(*) FROM public.instance_log_execution_details WHERE id='${uuid(600)}'`, a.assigned)}; ROLLBACK;`)).toBe('1')
    }
  })

  it('canonicalizes named/legacy execution rows without copying screenshots, messages, nested arguments or arbitrary details', () => {
    const big = 'RAW-DIAGNOSTIC-DATA'.repeat(12_000)
    const row = fields('agent_action', 'tools', { request_id: 'request', response_type: 'assistant_tool_call',
      status: 'running', step_id: 'step-3', source: { nested: big }, plan_id: big, other: big },
    { action: 'call', name: 'read_cloud_file', args: { document: big } }, { success: false, error: big, operation_outcome: 'failed' }, 'tool: args=RAW-DIAGNOSTIC-DATA')
    const log = project(row, `UPDATE ${base} SET screenshot_base64=repeat('RAW-DIAGNOSTIC-DATA',10000), parent_log_id='${uuid(700)}', duration_ms=50 WHERE id='${uuid(990)}';`)
    expect(log).toMatchObject({ details_deferred: true, log_type: 'tool_call', tool_name: 'tools', message: '', parent_log_id: uuid(700) })
    expect(log.details).toEqual({ request_id: 'request', response_type: 'assistant_tool_call', status: 'running', step_id: 'step-3',
      action: 'call', name: 'read_cloud_file', tool_success: false, tool_failed: true, has_result: true, operation_outcome: 'failed', duration_ms: 50 })
    expect(JSON.stringify(log)).not.toContain('RAW-DIAGNOSTIC-DATA')
    expect(JSON.stringify(log).length).toBeLessThan(1000)
    expect(project(fields('system', null, { response_type: 'assistant_tool_result', tool_name: 'computer' })))
      .toMatchObject({ details_deferred: true, log_type: 'tool_result', tool_name: 'computer' })
    expect(project(fields('system', null, {}, {}, {}, 'browser: action=open'),
      `UPDATE ${base} SET tool_call_id='call-1' WHERE id='${uuid(990)}';`))
      .toMatchObject({ details_deferred: true, log_type: 'tool_call', tool_name: 'browser' })
    expect(project(fields('tool_call', 'tool_lookup', {}, {}, {}, 'tool_lookup: thought_process=hidden, action=describe, name=webSearch')))
      .toMatchObject({ message: '', details: { action: 'describe', name: 'webSearch', has_result: false } })
  })

  it('represents a structured completion and actual failure evidence without fabricating a success', () => {
    expect(project(fields('tool_call', 'structured_output', {}, {}, {}, 'structured_output: event=step_completed, step=3, assistant_message=hidden')))
      .toMatchObject({ message: 'event=step_completed step=3', details_deferred: true })
    expect(project(fields('tool_call', 'show_artifact', {}, { title: 'hidden', thought_process: 'hidden' })))
      .toMatchObject({ message: '', details: { has_result: false }, details_deferred: true })
    expect(project(fields('tool_result', 'save', {}, {}, { success: 'yes', operation_outcome: 'unrecognized' }),
      `UPDATE ${base} SET is_error=true WHERE id='${uuid(990)}';`).details).toEqual({ has_result: true, tool_failed: true })
  })

  it('reduces the uncompressed JSON transfer size of a representative first page, not its 100-row window', () => {
    // 50 calls (~2.27 MB of results) + 10 recovery checkpoints (~2.16 MB),
    // interspersed with saved messages. Include 1,000 older heavy tool rows:
    // rendering the requested page must not summarize discarded executions.
    const oldFields = columns.slice(0, -1).concat('tool_args', 'tool_result', 'screenshot_base64').join(',')
    const bytes = (from: string, select: string) => `SELECT octet_length(json_agg(p)::text) FROM (
      SELECT ${select} FROM ${from} WHERE site_id='${a.site}' AND instance_id='${r.own}'
      ORDER BY created_at DESC, id DESC LIMIT 100) AS p;`
    const [raw, summary, summarizedCalls] = pg.db(`BEGIN; SET LOCAL track_functions='pl';
      CREATE INDEX idx_instance_logs_instance_created_at ON ${base}(instance_id,created_at DESC);
      INSERT INTO ${base}(id,site_id,instance_id,created_at,log_type,tool_name,details,tool_args,tool_result,message)
      SELECT gen_random_uuid(),'${a.site}','${r.own}',timestamptz '2026-12-16Z' - i * interval '1 second',
        CASE WHEN i % 10 = 0 THEN 'user_action' WHEN i % 2 = 1 THEN 'tool_call' ELSE 'agent_action' END,
        CASE WHEN i % 2 = 1 THEN 'tools' END,
        CASE WHEN i % 10 = 0 THEN jsonb_build_object('status','completed','request_id',i::text,
          'assistant_recovery',jsonb_build_object('snapshot',repeat('x',216000))) ELSE '{}' END,
        CASE WHEN i % 2 = 1 THEN '{"action":"call","name":"read_cloud_file"}'::jsonb ELSE '{}' END,
        CASE WHEN i % 2 = 1 THEN jsonb_build_object('success',true,'output',repeat('r',45400)) ELSE '{}' END,
        CASE WHEN i % 2 = 1 THEN 'tools: name=read_cloud_file, action=call' ELSE repeat('Saved text. ',70) END
      FROM generate_series(1,1100) i;
      ANALYZE ${base};
      ${actorSql(bytes(base, oldFields), a.assigned)}
      ${bytes(view, '*')}
      RESET ROLE; SELECT calls FROM pg_stat_xact_user_functions
        WHERE schemaname='instance_history_private' AND funcname='tool_details';
      ROLLBACK;`).split('\n').map(Number)
    expect(raw).toBeGreaterThan(4_430_000)
    expect(summary).toBeLessThan(raw / 30)
    expect(summarizedCalls).toBe(50)
    if (process.env.REPORT_HISTORY_BYTES === '1') console.info(JSON.stringify({ raw, summary, summarizedCalls }))
  })

  it.each([
    fields('tool_call', 'connector:private-canary', {}, {}, { success: true }),
    fields('tool_call', null, {}, {}, {}, 'connector:private-canary: args=legacy'),
    fields('tool_result', null, {}, {}, {}, ' report:private-canary: result=legacy'),
    fields('tool_call', 'hr_private-canary', {}, {}, { success: true }),
    fields('tool_call', 'tools', {}, { action: 'call', name: ' REPORT :private-canary' }),
    fields('tool_call', 'tools', {}, { action: 'list' }, { output: { tools: [{ account_label: 'private-canary' }] } }),
    fields('tool_call', 'tools', {}, { action: 'describe', name: 'private-canary', tool_origin: 'private-canary' }),
    fields('tool_call', 'tools', {}, { action: 'call', name: 'use_composio_tools', args: { action_name: 'report:private-canary' } }),
    fields('tool_call', 'tools', {}, { action: 'describe', name: 'private-canary' }, '{"private":"private-canary"}'),
    fields('tool_call', 'tools', {}, { name: { invalid: 'private-canary' } }),
    fields('tool_call', 'tool_lookup', {}, {}, {}, 'tool_lookup: action=search, query=connector:private-canary'),
    fields('tool_result', 'skill_lookup', {}, {}, { output: { connector_capabilities: { capabilities: ['private-canary'] } } }),
  ])('emits only safe private categories and outcome, not a private wrapper target', row => {
    const projected = project(row)
    expect(projected).toMatchObject({ message: '', details_deferred: true, details: { private_arguments: true } })
    expect(projected.details).not.toHaveProperty('name')
    expect(JSON.stringify(projected)).not.toContain('private-canary')
  })
})