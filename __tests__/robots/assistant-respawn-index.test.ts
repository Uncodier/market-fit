/** @jest-environment node */
import { isolatedPostgres, migration, postgresAvailable } from '../security/isolated-postgres'
import { baselineIndexes, bulkRows, cappedRows, edgeRows, expectedIds, schema, uuid } from './assistant-respawn-log-fixture'
import { preparedScan, shapes, type Shape } from './assistant-respawn-queries'

const index = 'idx_instance_logs_recovery_class'
const running = 'idx_instance_logs_recovery_running'
const migrations = [migration('20261215230000_index_assistant_respawn_scans.sql'),
  migration('20261215230001_index_assistant_respawn_running.sql')]
const modes = ['force_generic_plan', 'force_custom_plan'] as const
type Mode = typeof modes[number]
type Plan = { 'Node Type': string; 'Index Name'?: string; 'Index Cond'?: string; Plans?: Plan[];
  'Actual Rows': number; 'Rows Removed by Filter'?: number; 'Shared Hit Blocks': number; 'Shared Read Blocks': number }
type Explain = { Plan: Plan; 'Execution Time': number }
function flatten(plan: Plan): Plan[] { return [plan, ...(plan.Plans || []).flatMap(flatten)] }
const blocks = (p: Explain) => p.Plan['Shared Hit Blocks'] + p.Plan['Shared Read Blocks']

it('keeps each rollout independently runnable as one online index statement', () => {
  for (const ddl of migrations) {
    const statements = ddl.replace(/--[^\n]*/g, '').trim().split(';').filter(Boolean)
    expect(statements).toHaveLength(1)
    expect(statements[0]).toMatch(/^CREATE INDEX CONCURRENTLY idx_instance_logs_recovery_/)
  }
})

// Uses initdb/pg_ctl in a private Unix-socket directory; never DATABASE_URL.
// SECURITY_TEST_PG_BIN can select another local native installation.
const native = postgresAvailable ? describe : describe.skip
native('minute cron recovery scans (native PostgreSQL)', () => {
  const pg = isolatedPostgres()
  const before = new Map<string, { rows: string; plan: Explain }>()
  const run = (s: Shape, m: Mode, explain = false) => {
    const q = preparedScan(s)
    return pg.db(`SET ROLE service_role; SET plan_cache_mode=${m}; ${q.prepare}
      ${explain ? 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)' : ''} ${q.execute}`)
  }
  const plan = (s: Shape, m: Mode): Explain => JSON.parse(run(s, m, true))[0]

  const waitFor = async (query: string) => {
    for (let i = 0; i < 100; i++) {
      if (pg.db(query) === 't') return
      await new Promise(resolve => setTimeout(resolve, 30))
    }
    throw new Error(`Timed out waiting for local PostgreSQL condition: ${query}`)
  }

  beforeAll(async () => {
    pg.start()
    pg.db(schema)
    pg.db(bulkRows)
    pg.db(edgeRows)
    for (const idx of baselineIndexes) pg.db(`CREATE INDEX ${idx};`)
    pg.db('VACUUM ANALYZE instance_logs;')
    for (const mode of modes) for (const shape of shapes) {
      before.set(`${mode}/${shape}`, { rows: run(shape, mode), plan: plan(shape, mode) })
    }
    // Hold an uncommitted writer before each concurrent build. When the builder
    // is visibly waiting, a second, time-bounded writer must still succeed.
    // Use a session advisory lock as a gate, released by closing its *local*
    // backend in finally rather than relying on racing pg_sleep vs the build.
    for (const ddl of migrations) await buildAlongsideWrite(ddl)
    pg.db('ANALYZE instance_logs;')
    const [heap, toast, size, small, valid] = pg.db(`SELECT pg_relation_size('instance_logs'),
      pg_relation_size(reltoastrelid), pg_relation_size('${index}'), pg_relation_size('${running}'),
      (SELECT bool_and(indisvalid AND indisready) FROM pg_index WHERE indexrelid IN ('${index}'::regclass,'${running}'::regclass))
      FROM pg_class WHERE oid='instance_logs'::regclass`).split('|')
    expect(valid).toBe('t')
    expect(Number(size) + Number(small)).toBeLessThan(Number(heap) / 50)
    console.info(`fixture heap=${heap} toast heap=${toast} btrees=${size}+${small} bytes; both ready+valid, concurrent writes succeeded`)
  }, 120_000)
  afterAll(pg.stop)

  async function buildAlongsideWrite(ddl: string) {
    const gate = pg.concurrent(`SET application_name='recovery-test-gate'; SELECT pg_advisory_lock(77); SELECT pg_sleep(12);`)
      .catch(() => {}) // the disposable gate connection is intentionally terminated below
    const pending: Promise<string>[] = []
    const start = (sql: string) => {
      const task = pg.concurrent(sql)
      pending.push(task)
      void task.catch(() => {}) // rethrown by Promise.all below, after cleanup
    }
    try {
      await waitFor(`SELECT EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND granted AND objid=77)`)
      start(`SET application_name='recovery-test-writer'; BEGIN;
        UPDATE instance_logs SET message='writer 1' WHERE id='${uuid(1)}'; SELECT pg_advisory_xact_lock(77); COMMIT;`)
      await waitFor(`SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='recovery-test-writer' AND wait_event='advisory')`)
      start(`SET lock_timeout='5s'; SET statement_timeout='15min'; ${ddl}`)
      await waitFor(`SELECT EXISTS(SELECT FROM pg_stat_progress_create_index WHERE relid='instance_logs'::regclass
        AND phase='waiting for writers before build')`)
      pg.db(`SET lock_timeout='500ms'; UPDATE instance_logs SET message='writer 2' WHERE id='${uuid(2)}';`)
    } finally {
      pg.db(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='recovery-test-gate'`)
      await Promise.all([gate, ...pending])
    }
  }

  for (const mode of modes) it.each(shapes)(`${mode}: %s retains ordered projections and bounds heap work`, shape => {
    const baseline = before.get(`${mode}/${shape}`)!
    const rows = run(shape, mode)
    expect(rows).toBe(baseline.rows)
    expect(rows.split('\n').map(row => row.split('|')[0]).sort()).toEqual(expectedIds(shape))
    const optimized = plan(shape, mode)
    const nodes = flatten(optimized.Plan)
    const indexPaths = (p: Explain) => flatten(p.Plan).map(n => n['Index Name']).filter(Boolean).join('+')
    console.info(`${mode} ${shape} rows=${optimized.Plan['Actual Rows']} ` +
      `indexes=${indexPaths(baseline.plan)} -> ${indexPaths(optimized)} ` +
      `shared blocks=${blocks(baseline.plan)} -> ${blocks(optimized)} ` +
      `execution ms=${baseline.plan['Execution Time']} -> ${optimized['Execution Time']}`)
    expect(nodes.some(n => n['Node Type'].includes('Seq Scan'))).toBe(false)
    if (mode === 'force_generic_plan') {
      const cond = nodes.find(n => n['Index Name'] === index)?.['Index Cond']
      expect(cond).toMatch(/trusted_user_action = \$\d+/)
      expect(cond).toMatch(/log_type = \$\d+/)
      expect(blocks(optimized)).toBeLessThan(blocks(baseline.plan))
    } else if (shape.startsWith('branch')) {
      expect(nodes.some(n => n['Index Name'] === running)).toBe(true)
      expect(blocks(optimized)).toBeLessThan(blocks(baseline.plan) / 2)
    }
  })

  it('re-evaluates resolved/reopened status and revision on old actions at the next scan', () => {
    const target = uuid(2) // older than 24h, but with recent activity
    const edit = (details: string) => pg.db(`UPDATE instance_logs SET details=${details} WHERE id='${target}'`)
    edit(`jsonb_set(details,'{status}','"completed"')`)
    for (const mode of modes) for (const s of shapes) expect(run(s, mode)).not.toContain(target)
    edit(`jsonb_set(jsonb_set(details,'{status}','"running"'),'{assistant_recovery,revision}','"v-late"')`)
    for (const mode of modes) {
      expect(run('branch-gear', mode)).toContain('v-late')
      expect(run('branch-stranded', mode)).toContain(target)
      expect(run('main-gear', mode)).not.toContain(target)
      expect(run('main-stranded', mode)).not.toContain(target)
    }
  })

  it('filters before both caps, preserving the Gear id tie-break and stranded newest-first', () => {
    pg.db(cappedRows)
    for (const shape of shapes) {
      const got = run(shape, 'force_generic_plan').split('\n').map(row => row.split('|')[0])
      if (shape.endsWith('gear')) {
        expect(got).toEqual(Array.from({ length: 100 }, (_, i) => uuid(1001 + i)))
      } else {
        // No tie-break in stranded: compare the tie as a set, not a new id order.
        const n = got.map(id => Number(id.slice(-12)) - 1000)
        expect(n.map(i => i === 101 ? 100 : i)).toEqual(Array.from({ length: 200 }, (_, j) => {
          const i = 225 - j
          return i === 101 ? 100 : i
        }))
        expect(new Set(got).size).toBe(200)
      }
    }
  })
})