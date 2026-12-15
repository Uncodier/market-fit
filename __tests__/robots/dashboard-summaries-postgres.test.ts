/** @jest-environment node */
import { actorSql, ids, isolatedPostgres, postgresAvailable, uuid } from '../security/isolated-postgres'
import { change, children, installDashboardFixture, robot } from './dashboard-summaries-fixture'

const fn = 'public.get_robot_dashboard_summaries'
const signature = `${fn}(uuid,uuid[],boolean,boolean,boolean,boolean,boolean)`
const batch = (...values: string[]) => `ARRAY[${values.map(v => `'${v}'`).join(',')}]::uuid[]`
const call = (flags = '', robots = batch(robot.own), site = `'${ids.site}'`) =>
  `${fn}(${site}, ${robots}${flags ? `, ${flags}` : ''})`
const rows = (source: string) => `SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.instance_id),'[]'::jsonb) FROM ${source} x`
const all = 'true,true,true,true,true'
const notRead = { avatar_path: null, node_count: null, workflow_count: null, asset_count: null,
  requirement_count: null, recent_assets: null, agent_message: null, user_message: null }
const empty = { ...notRead, node_count: 0, workflow_count: 0, asset_count: 0, requirement_count: 0, recent_assets: [] }
type Plan = { 'Node Type': string; 'Index Name'?: string; 'Actual Loops': number; 'Actual Rows': number; Plans?: Plan[] }
const operators = (node: Plan): Plan[] => [node, ...(node.Plans ?? []).flatMap(operators)]

if (process.env.REQUIRE_REAL_POSTGRES === '1' && !postgresAvailable) throw Error('Socket-only PostgreSQL required')
;(postgresAvailable ? describe : describe.skip)('robot dashboard summaries in isolated native PostgreSQL', () => {
  const pg = isolatedPostgres()
  const read = (source: string, user = ids.collaborator) => JSON.parse(pg.call(rows(source), user))
  beforeAll(() => {
    pg.start()
    installDashboardFixture(pg.db)
  }, 30_000)
  afterAll(pg.stop)

  it('returns compact deterministic previews and exact counts, not capped or distinct counts', () => {
    expect(read(call(all))).toEqual([{
      instance_id: robot.own, node_count: 1003, workflow_count: 3, asset_count: 1006, requirement_count: 1001,
      avatar_path: 'visible.png',
      recent_assets: [
        { id: uuid(304), file_path: 'recent.txt', file_type: 'text/plain', name: 'Most recent' },
        { id: uuid(303), file_path: 'doc.pdf', file_type: 'application/pdf', name: 'Doc' },
        { id: uuid(302), file_path: 'not-image', file_type: 'Image/png', name: 'Case-sensitive' },
      ].map(asset => ({ ...asset, created_at: expect.stringMatching(/^2026-03-02T/) })),
      user_message: { message: 'visible user', created_at: expect.stringMatching(/^2026-03-01T/),
        attachment_count: 1, attachment_name: 'report.pdf' },
      agent_message: { message: 'visible system', created_at: expect.stringMatching(/^2026-03-01T/),
        attachment_count: 2, attachment_name: null },
    }])
    expect(read(call(all), ids.owner)[0]).toMatchObject({ workflow_count: 4, asset_count: 1007, requirement_count: 1002,
      avatar_path: 'private.png', user_message: { message: 'owner user' }, agent_message: { message: 'owner agent' } })
  })

  it('preserves both parent and child RLS even for a member of both sites', () => {
    const inputs = batch(robot.own, robot.other, robot.own, robot.private, robot.archived, uuid(9999))
    // Prove the adversarial rows would qualify without an explicit child site
    // check or without going through remote_instances (not safe fixture dead rows).
    expect(pg.call(`SELECT count(*) FROM assets WHERE instance_id='${robot.own}' AND site_id='${ids.otherSite}'`, ids.collaborator)).toBe('1')
    expect(pg.call(`SELECT count(*) FROM assets WHERE instance_id='${robot.private}'`, ids.collaborator)).toBe('1')
    const result = read(call(all, inputs))
    expect(result.map((r: { instance_id: string }) => r.instance_id)).toEqual([robot.own, robot.archived])
    expect(result[0]).toEqual(read(call(all))[0])
    expect(result[1]).toEqual({ instance_id: robot.archived, ...empty })
    expect(read(call(all, inputs, `'${ids.otherSite}'`))).toEqual([
      { ...empty, instance_id: robot.other, asset_count: 1, avatar_path: 'other.png', recent_assets: [expect.objectContaining({ file_path: 'other.png' })] },
    ])
    for (const user of [ids.foreign, ids.inactive]) expect(read(call(all, inputs), user)).toEqual([])
    expect(read(call(all, inputs), ids.admin).map((r: { instance_id: string }) => r.instance_id))
      .toEqual([robot.own, robot.private, robot.archived])
  })

  it('restricts EXECUTE to the browser role, never bypassing caller privileges', () => {
    expect(pg.db(`SELECT NOT prosecdef AND provolatile='s' FROM pg_proc WHERE oid='${signature}'::regprocedure`)).toBe('t')
    for (const role of ['anon', 'service_role']) {
      expect(() => pg.call(`SELECT * FROM ${call(all)}`, ids.owner, role)).toThrow(/permission denied for function/)
    }
    expect(() => pg.db(`BEGIN; REVOKE SELECT ON assets FROM authenticated;
      ${actorSql(`SELECT * FROM ${call('p_include_avatar => true')}`)}; ROLLBACK;`)).toThrow(/permission denied for table assets/)
  })

  it('rejects null scopes/arrays and oversized raw inputs rather than silently dropping ids', () => {
    for (const query of [call('', batch(), 'NULL'), call('', 'NULL'), call('', `array_fill('${robot.own}'::uuid,ARRAY[51])`)]) {
      expect(() => pg.call(`\\set VERBOSITY verbose\nSELECT * FROM ${query}`)).toThrow(/22023/)
    }
    expect(read(call(all, batch()))).toEqual([])
    expect(read(call(all, 'ARRAY[NULL]::uuid[]'))).toEqual([])
    expect(read(call('', `array_fill('${robot.own}'::uuid,ARRAY[50])`))).toEqual([{ instance_id: robot.own, ...notRead }])
  })

  it('handles a full batch without mixing groups or dropping the last robot', () => {
    const group = Array.from({ length: 50 }, (_, i) => uuid(2000 + i))
    const pairs = group.map((id, i) => `('${id}'::uuid, ${i + 1})`).join(',')
    const values = `(VALUES ${pairs}) v(id,n)`
    const source = call('p_include_nodes => true, p_include_counts => true', batch(...group))
    const result = pg.db(`BEGIN;
      INSERT INTO remote_instances(id,site_id,user_id) SELECT id,'${ids.site}','${ids.collaborator}' FROM ${values};
      INSERT INTO instance_nodes(site_id,instance_id,type) SELECT '${ids.site}',id,'workflow' FROM ${values},generate_series(1,v.n);
      INSERT INTO assets(site_id,instance_id) SELECT '${ids.site}',id FROM ${values},generate_series(1,51-v.n);
      ${actorSql(rows(source), ids.collaborator)}; ROLLBACK;`)
    expect(JSON.parse(result)).toEqual(group.map((id, i) => ({ ...notRead,
      instance_id: id, node_count: i + 1, workflow_count: 0, asset_count: 50 - i, requirement_count: 0 })))
  })

  it.each([
    { flag: '', tables: [], expected: notRead },
    { flag: 'p_include_avatar => true', tables: ['assets'], expected: { ...notRead, avatar_path: 'visible.png' } },
    { flag: 'p_include_nodes => true', tables: ['instance_nodes'], expected: { ...notRead, node_count: 1003, workflow_count: 3 } },
    { flag: 'p_include_counts => true', tables: ['assets', 'requirement_status'], expected: { ...notRead, asset_count: 1006, requirement_count: 1001 } },
    { flag: 'p_include_recent_assets => true', tables: ['assets'], expected: { ...notRead, recent_assets: expect.any(Array) } },
    { flag: 'p_include_messages => true', tables: ['instance_logs'], expected: { ...notRead, user_message: expect.any(Object), agent_message: expect.any(Object) } },
  ])('does not even require grants on opted-out tables ($flag)', ({ flag, tables, expected }) => {
    const revoked = children.filter(t => !tables.includes(t))
    const result = pg.db(`BEGIN; REVOKE SELECT ON ${revoked.join(',')} FROM authenticated;
      ${actorSql(rows(call(flag)), ids.collaborator)}; ROLLBACK;`)
    expect(JSON.parse(result)).toEqual([{ instance_id: robot.own, ...expected }])
  })

  it.each([
    { details: '{"attachments": [{"name":"first", "file_name":"second", "title":"third"}]}', count: 1, name: 'first' },
    { details: '{"attachments": [{"name":{"secret":"nested"}, "file_name":"", "title":"third"}]}', count: 1, name: 'third' },
    { details: '{"attachments": [{"url":"secret"}]}', count: 1, name: null },
    { details: '{"attachments": {"name":"secret"}}', count: 0, name: null },
    { details: 'null', count: 0, name: null },
  ])('extracts only safe attachment display fields ($details)', ({ details, count, name }) => {
    const result = pg.db(`BEGIN; UPDATE instance_logs SET message='', details='${details}' WHERE id='${uuid(402)}';
      ${actorSql(rows(call('p_include_messages => true')), ids.collaborator)}; ROLLBACK;`)
    expect(JSON.parse(result)[0].user_message).toEqual({ message: '', created_at: expect.any(String), attachment_count: count, attachment_name: name })
  })

  it('uses the existing partial image index and reads only the top image for an avatar', () => {
    // EXPLAIN on PL/pgSQL itself is just Function Scan. Plan the actual branch
    // SQL against the same RLS role and indexes; no forced index planner GUCs.
    const body = change.split('IF p_include_avatar THEN')[1].split('END IF;')[0]
      .replace(' INTO avatars', '').replaceAll('visible_ids', batch(robot.own)).replaceAll('p_site_id', `'${ids.site}'::uuid`)
    const plan = operators(JSON.parse(pg.call(`EXPLAIN (ANALYZE, FORMAT JSON) ${body}`, ids.collaborator))[0].Plan)
    expect(plan).toContainEqual(expect.objectContaining({ 'Index Name': 'assets_instance_image_created_id_idx', 'Actual Rows': 1 }))
    expect(plan).toContainEqual(expect.objectContaining({ 'Node Type': 'Limit', 'Actual Rows': 1 }))
    expect(plan.some(node => node['Node Type'] === 'Seq Scan')).toBe(false)
  })

  it('probes indexed log types with LIMIT 1 instead of pulling or sorting whole message histories', () => {
    const body = change.split('IF p_include_messages THEN')[1].split('END IF;')[0]
      .replace(' INTO messages', '').replaceAll('visible_ids', batch(robot.own)).replaceAll('p_site_id', `'${ids.site}'::uuid`)
    const explain = pg.db(`BEGIN;
      INSERT INTO instance_logs(site_id,instance_id,log_type,message,created_at)
      SELECT '${ids.site}','${robot.own}',(ARRAY['tool_call','agent_action','system','user_action'])[1+i%4],'old',
        '2025-01-01Z'::timestamptz + i * interval '1 second' FROM generate_series(1,12000) g(i);
      ANALYZE instance_logs;
      ${actorSql(`EXPLAIN (ANALYZE, FORMAT JSON) ${body}`, ids.collaborator)} ROLLBACK;`)
    const plan = operators(JSON.parse(explain)[0].Plan)
    expect(plan).toContainEqual(expect.objectContaining({ 'Index Name': 'idx_instance_logs_lookup', 'Actual Loops': 3 }))
    expect(plan).toContainEqual(expect.objectContaining({ 'Node Type': 'Limit', 'Actual Rows': 1, 'Actual Loops': 3 }))
    expect(plan.some(node => node['Node Type'] === 'Seq Scan')).toBe(false)
  })
})