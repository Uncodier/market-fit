/** @jest-environment node */
import { isolatedPostgres, postgresAvailable, uuid } from '../security/isolated-postgres'
import {
  day, id, insertInstants, installPerformanceFixture, performanceMigration, reportSql, zero,
  type PerformanceReport,
} from './performance-postgres-fixture'

const suite = postgresAvailable ? describe : describe.skip
const start = '2026-03-10T00:00:00.000Z'
const end = '2026-03-12T23:59:59.999Z'
const all = (count: number) => Object.fromEntries(Object.keys(zero).map(key => [key, count]))

suite('performance aggregation in disposable socket-only PostgreSQL', () => {
  const pg = isolatedPostgres()
  const report = (from = start, to = end, segment?: string, site = id.site): PerformanceReport =>
    JSON.parse(pg.db(`SET ROLE service_role; ${reportSql(from, to, segment, site)}`))
  beforeAll(() => pg.start(), 30000)
  afterAll(() => pg.stop())
  beforeEach(() => installPerformanceFixture(pg.db))

  it('returns numerical zero totals and every UTC calendar day, including equal endpoints', () => {
    expect(report()).toEqual({ current: zero, previous: zero,
      chartData: ['2026-03-10', '2026-03-11', '2026-03-12'].map(date => day(date)) })
    expect(report(start, start).chartData).toEqual([day('2026-03-10')])
    expect(report(start, end, id.otherSegment, id.other).current).toEqual(zero)
  })

  it('counts more than 1000 source rows without row-download truncation', () => {
    pg.db(`WITH leads AS (
      INSERT INTO public.leads(site_id,segment_id,created_at)
        SELECT '${id.site}','${id.segment}','${start}' FROM generate_series(1,1507) RETURNING *
      ), conversations AS (
        INSERT INTO public.conversations(site_id,lead_id,created_at)
          SELECT site_id,id,created_at FROM leads RETURNING *
      ), messages AS (
        INSERT INTO public.messages(conversation_id,created_at,role)
          SELECT id,created_at,'user' FROM conversations
      ), tasks AS (
        INSERT INTO public.tasks(site_id,lead_id,created_at,scheduled_date,type)
          SELECT site_id,id,created_at,created_at,'call' FROM leads
      ) INSERT INTO public.sales(site_id,segment_id,created_at,status)
          SELECT site_id,segment_id,created_at,'pending' FROM leads;`)
    const result = report()
    expect(result.current).toEqual(all(1507))
    expect(result.previous).toEqual(zero)
    expect(result.chartData).toEqual([
      day('2026-03-10', { leadsCreated: 1507, conversations: 1507, engagement: 1507, tasks: 1507, meetings: 1507, sales: 1507 }),
      day('2026-03-11'), day('2026-03-12'),
    ])
    expect(report(start, end, id.segment)).toEqual(result)
    // Exercise the exact SQL body with EXPLAIN, rather than the opaque PL/pgSQL
    // Result node. Duplicate messages must not inflate totals or require a
    // second message scan for contacted versus engagement versus the chart.
    pg.db(`INSERT INTO public.messages(conversation_id,created_at,role)
      SELECT c.id,c.created_at,'user' FROM public.conversations c CROSS JOIN generate_series(1,7);
      ANALYZE public.leads; ANALYZE public.conversations; ANALYZE public.messages;`)
    const bindings: Record<string, string> = {
      p_site_id: `'${id.site}'::uuid`, p_segment_id: 'NULL::uuid',
      p_start: `'${start}'::timestamptz`, p_end: `'${end}'::timestamptz`,
      v_previous_start: "'2026-03-07T00:00:00.000Z'::timestamptz",
      v_previous_end: "'2026-03-09T23:59:59.999Z'::timestamptz",
      v_zero: `'${JSON.stringify(zero)}'::jsonb`,
    }
    const query = performanceMigration.slice(performanceMigration.indexOf('WITH periods'),
      performanceMigration.indexOf('INTO v_result;')).replace(
      /\b(p_site_id|p_segment_id|p_start|p_end|v_previous_start|v_previous_end|v_zero)\b/g,
      token => bindings[token])
    const explain = JSON.parse(pg.db(`SET ROLE service_role; EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query}`))[0]
    type Plan = { 'Relation Name'?: string; Plans?: Plan[] }
    const nodes = (plan: Plan): Plan[] => [plan, ...(plan.Plans ?? []).flatMap(nodes)]
    expect(nodes(explain.Plan).filter(plan => plan['Relation Name'] === 'messages')).toHaveLength(1)
    expect(report()).toEqual(result)
    console.info('Disposable performance aggregation EXPLAIN', {
      leads: 1507, messages: 12056, executionMs: explain['Execution Time'],
      planningMs: explain['Planning Time'], responseBytes: Buffer.byteLength(JSON.stringify(result)),
    })
  })

  it('shares distinct lead counts across duplicate messages, conversations and days', () => {
    insertInstants(pg.db, [start, start])
    pg.db(`UPDATE public.messages SET role='assistant';
      INSERT INTO public.conversations(site_id,lead_id,created_at)
        SELECT site_id,id,'2025-01-01' FROM public.leads ORDER BY id LIMIT 1;
      INSERT INTO public.messages(conversation_id,created_at,role)
        SELECT c.id,t.at,'user' FROM public.conversations c
        CROSS JOIN (VALUES ('2026-03-10T23:00:00Z'::timestamptz),
          ('2026-03-11T01:00:00Z'::timestamptz)) t(at)
        CROSS JOIN generate_series(1,3)
        WHERE c.lead_id=(SELECT id FROM public.leads ORDER BY id LIMIT 1);
      INSERT INTO public.messages(conversation_id,created_at,role)
        SELECT id,'2026-03-08','user' FROM public.conversations;
      INSERT INTO public.conversations(site_id,created_at) VALUES ('${id.site}','${start}');
      INSERT INTO public.messages(conversation_id,created_at,role)
        SELECT id,'${start}','user' FROM public.conversations WHERE lead_id IS NULL;`)
    const result = report()
    expect(result.current).toEqual({ ...all(2), conversations: 3, engagement: 1 })
    expect(result.previous).toEqual({ ...zero, contacted: 2, engagement: 2 })
    expect(result.chartData.map(row => row.engagement)).toEqual([1, 1, 0])
    expect(result.chartData.every(row => !('contacted' in row))).toBe(true)
  })

  it('isolates both periods and all metric sources by segment and tenant', () => {
    insertInstants(pg.db, [start, '2026-03-08T12:00:00Z'])
    insertInstants(pg.db, [start, start, '2026-03-08T12:00:00Z'], id.otherSegment)
    insertInstants(pg.db, [start, '2026-03-08T12:00:00Z'], id.segment, id.other)
    const filtered = report(start, end, id.segment)
    expect(filtered.current).toEqual(all(1))
    expect(filtered.previous).toEqual(all(1))
    expect(report().current).toEqual(all(3))
    expect(report().previous).toEqual(all(2))
    // Sales use their own segment, not any lead's segment.
    pg.db(`UPDATE public.sales SET segment_id='${id.otherSegment}' WHERE site_id='${id.site}';`)
    expect(report(start, end, id.segment).current.sales).toBe(0)
    expect(report(start, end, id.segment).previous.sales).toBe(0)
  })

  it('rejects corrupt cross-site lead links in both directions, even without a segment', () => {
    insertInstants(pg.db, [start, '2026-03-08T12:00:00Z'])
    insertInstants(pg.db, [start, '2026-03-08T12:00:00Z'], id.segment, id.other)
    const before = report()
    pg.db(`WITH bad AS (
      INSERT INTO public.conversations(site_id,lead_id,created_at)
        SELECT CASE WHEN site_id='${id.site}' THEN '${id.other}'::uuid ELSE '${id.site}'::uuid END,
          id,created_at FROM public.leads RETURNING *
      ) INSERT INTO public.messages(conversation_id,created_at,role)
        SELECT id,created_at,'user' FROM bad;
      INSERT INTO public.tasks(site_id,lead_id,created_at,scheduled_date,type)
        SELECT CASE WHEN site_id='${id.site}' THEN '${id.other}'::uuid ELSE '${id.site}'::uuid END,
          id,created_at,created_at,'meeting' FROM public.leads;`)
    expect(report()).toEqual(before)
    expect(report(start, end, id.segment)).toEqual(before)
    expect(report(start, end, undefined, id.other).current).toEqual(all(1))
  })

  it('matches legacy JavaScript millisecond boundaries and excludes the sub-ms gap', () => {
    const from = '2026-03-10T12:00:00.123Z'
    const to = '2026-03-12T12:00:00.456Z'
    const prevEnd = new Date(Date.parse(from) - 1).toISOString()
    const prevStart = new Date(Date.parse(prevEnd) - (Date.parse(to) - Date.parse(from))).toISOString()
    insertInstants(pg.db, [prevStart, prevEnd, from, to,
      new Date(Date.parse(prevStart) - 1).toISOString(), new Date(Date.parse(to) + 1).toISOString(),
      '2026-03-10T12:00:00.122500Z'])
    const result = report(from, to)
    expect(result.current).toEqual(all(2))
    expect(result.previous).toEqual(all(2))
    expect(result.chartData.map(row => row.leadsCreated)).toEqual([1, 0, 1])
  })

  it('uses UTC calendar days and elapsed previous periods regardless of timezone or DST', () => {
    const from = '2026-03-08T01:30:00-05:00'
    const to = '2026-03-10T01:30:00-04:00'
    const prevEnd = new Date(Date.parse(from) - 1).toISOString()
    const prevStart = new Date(Date.parse(prevEnd) - (Date.parse(to) - Date.parse(from))).toISOString()
    insertInstants(pg.db, [from, to, prevStart, prevEnd, '2026-03-08T20:00:00-07:00'])
    const result: PerformanceReport = JSON.parse(pg.db(
      `SET TIME ZONE 'America/New_York'; SET ROLE service_role; ${reportSql(from, to)}`))
    expect(result).toEqual(report(from, to))
    expect(result.current).toEqual(all(3))
    expect(result.previous).toEqual(all(2))
    expect(result.chartData.map(row => row.date)).toEqual(['2026-03-08', '2026-03-09', '2026-03-10'])
    expect(result.chartData.map(row => row.leadsCreated)).toEqual([1, 1, 1])
  })

  it('counts meetings by scheduled_date and type OR stage, not task creation or status', () => {
    pg.db(`INSERT INTO public.tasks(site_id,created_at,scheduled_date,type,stage)
      SELECT '${id.site}','2025-01-01','${start}',type,NULL
        FROM unnest(ARRAY['call','meeting','website_visit','demo','onboarding']) type;
      INSERT INTO public.tasks(site_id,created_at,scheduled_date,type,stage) VALUES
        ('${id.site}','2025-01-01','${end}','email','consideration'),
        ('${id.site}','2025-01-01','${end}','call','consideration'),
        ('${id.site}','${start}','2026-03-08','demo',NULL),
        ('${id.site}','${start}',NULL,'meeting',NULL),
        ('${id.site}','${start}','${start}','email','awareness'),
        ('${id.site}','${start}','2027-01-01','call',NULL);
      INSERT INTO public.sales(site_id,created_at,status)
        SELECT '${id.site}','${start}',status
          FROM unnest(ARRAY['pending','cancelled','paid','refunded',NULL]) status;`)
    const result = report()
    expect(result.current).toEqual({ ...zero, meetings: 7, tasks: 4, sales: 5 })
    expect(result.previous).toEqual({ ...zero, meetings: 1 })
    expect(result.chartData).toEqual([
      day('2026-03-10', { tasks: 4, meetings: 5, sales: 5 }), day('2026-03-11'), day('2026-03-12', { meetings: 2 }),
    ])
    expect(report(start, end, id.segment).current).toEqual(zero)
  })

  it.each([
    ['NULL', `'${start}'`, `'${end}'`], [`'${id.site}'`, 'NULL', `'${end}'`],
    [`'${id.site}'`, `'${start}'`, 'NULL'], [`'${id.site}'`, "'-infinity'", `'${end}'`],
    [`'${id.site}'`, `'${start}'`, "'infinity'"], [`'${id.site}'`, `'${end}'`, `'${start}'`],
    [`'${id.site}'`, "'2020-01-01'", "'2020-01-01'::timestamptz + interval '3660 days 1 millisecond'"],
  ])('rejects invalid input (%s, %s, %s)', (site, from, to) => {
    expect(() => pg.db(`SET ROLE service_role; SELECT public.read_performance_report(${site},${from},${to})`))
      .toThrow(/required|exceeds/)
  })

  it('accepts the exact hard ceiling and rejects malformed timestamp casts', () => {
    const to = new Date(Date.parse(start) + 3660 * 86400000).toISOString()
    expect(report(start, to).chartData).toHaveLength(3661)
    expect(() => report('not-a-date')).toThrow('invalid input syntax')
  })

  it('grants execution only to service_role and preserves invoker RLS and table ACLs', () => {
    const signature = 'public.read_performance_report(uuid,timestamptz,timestamptz,uuid)'
    const metadata = JSON.parse(pg.db(`SELECT json_build_object('stable',provolatile,
      'definer',prosecdef,'config',proconfig) FROM pg_proc WHERE oid='${signature}'::regprocedure`))
    expect(metadata).toEqual({ stable: 's', definer: false, config: ['search_path=""', 'TimeZone=UTC'] })
    for (const role of ['anon', 'authenticated']) {
      expect(pg.db(`SELECT has_function_privilege('${role}','${signature}','EXECUTE')`)).toBe('f')
      expect(() => pg.db(`SET ROLE ${role}; ${reportSql(start, end)}`)).toThrow('permission denied for function')
    }
    pg.db('CREATE ROLE performance_unprivileged; GRANT USAGE ON SCHEMA public TO performance_unprivileged;')
    expect(pg.db(`SELECT has_function_privilege('performance_unprivileged','${signature}','EXECUTE')`)).toBe('f')
    insertInstants(pg.db, [start])
    expect(report().current).toEqual(all(1))
    expect(pg.db(`SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relrowsecurity`)).toBe('5')
    expect(pg.db(`SELECT count(*) FROM pg_policies WHERE schemaname='public'`)).toBe('5')
    expect(pg.db('SET ROLE authenticated; SELECT count(*) FROM public.leads')).toBe('0')
    // A test-only execute grant proves SECURITY INVOKER still observes caller RLS.
    pg.db(`GRANT EXECUTE ON FUNCTION ${signature} TO authenticated`)
    expect(JSON.parse(pg.db(`SET ROLE authenticated; ${reportSql(start, end)}`)).current).toEqual(zero)
    pg.db(`REVOKE SELECT ON public.messages FROM service_role`)
    expect(() => report()).toThrow('permission denied for table messages')
  })

  it('installs the expected index and safely replays its own DDL', () => {
    pg.db(performanceMigration)
    expect(pg.db(`SELECT indexdef FROM pg_indexes WHERE indexname='conversations_site_created_at_performance_idx'`))
      .toContain('USING btree (site_id, created_at)')
    expect(performanceMigration).toContain("SET LOCAL lock_timeout = '2s'")
    expect(performanceMigration).toContain("SET LOCAL statement_timeout = '30s'")
    expect(performanceMigration.match(/FROM public\.messages|JOIN public\.messages/g)).toHaveLength(1)
    expect(report(start, end, uuid(999)).current).toEqual(zero)
  })

  it('fails closed rather than hiding a same-name incompatible index', () => {
    pg.db(`DROP INDEX public.conversations_site_created_at_performance_idx;
      CREATE INDEX conversations_site_created_at_performance_idx ON public.conversations(created_at,site_id);`)
    expect(() => pg.db(performanceMigration)).toThrow('Incompatible conversations_site_created_at_performance_idx')
    expect(pg.db(`SELECT indexdef FROM pg_indexes WHERE indexname='conversations_site_created_at_performance_idx'`))
      .toContain('USING btree (created_at, site_id)')
  })
})