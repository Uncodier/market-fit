/** @jest-environment node */
import { randomBytes, createHmac } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { fetch as nodeFetch } from 'next/dist/compiled/@edge-runtime/primitives/fetch'
import { PostgrestClient } from '@supabase/postgrest-js'
import { createClient } from '@/lib/supabase/client'
import { readTabPreviews } from '@/app/components/robots/use-robot-tab-previews'
import { ids, isolatedPostgres, postgresAvailable, uuid } from '../security/isolated-postgres'
import { installDashboardFixture, robot } from './dashboard-summaries-fixture'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
const binary = process.env.POSTGREST_TEST_BIN ?? '/opt/homebrew/bin/postgrest'
const available = postgresAvailable && existsSync(binary)
if (process.env.REQUIRE_ROBOT_PREVIEW_REST === '1' && !available) throw new Error('PostgreSQL and PostgREST required')

;(available ? describe : describe.skip)('tab previews through the real Data API, without the dashboard RPC', () => {
  const pg = isolatedPostgres(), secret = randomBytes(32).toString('hex')
  let child: ChildProcess | undefined, url: string, lastRequest: string, authorization: string
  function asUser(sub: string) {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const signed = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ role: 'authenticated', sub })}`
    const token = `${signed}.${createHmac('sha256', secret).update(signed).digest('base64url')}`
    authorization = `Bearer ${token}`
    const client = new PostgrestClient(url, { headers: { Authorization: authorization }, fetch: (input, init) => {
      lastRequest = String(input)
      return nodeFetch(lastRequest, init)
    } })
    jest.mocked(createClient).mockReturnValue(client)
  }
  beforeAll(async () => {
    pg.start(); installDashboardFixture(pg.db)
    pg.db(`DROP FUNCTION public.get_robot_dashboard_summaries(uuid,uuid[],boolean,boolean,boolean,boolean,boolean);
      INSERT INTO instance_nodes(site_id,instance_id,type,only_for) VALUES
        ('${ids.site}','${robot.archived}','wf-condition',NULL), ('${ids.site}','${robot.archived}','wf-step','${ids.owner}'),
        ('${ids.otherSite}','${robot.archived}','wf-trigger',NULL);`)
    const server = createServer().listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Loopback port required')
    await new Promise<void>(resolve => server.close(() => resolve()))
    url = `http://127.0.0.1:${address.port}`
    child = spawn(binary, [], { stdio: 'ignore', env: {
      NODE_ENV: 'test', PATH: '/usr/bin:/bin', DYLD_LIBRARY_PATH: '/opt/homebrew/opt/postgresql@17/lib/postgresql',
      PGRST_DB_URI: `postgresql://auditor@/postgres?host=${pg.db('SHOW unix_socket_directories')}&port=55469`,
      PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: String(address.port), PGRST_ADMIN_SERVER_PORT: '0',
      PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: secret, PGRST_DB_PLAN_ENABLED: 'true',
    } })
    await once(child, 'spawn')
    for (let i = 0; i < 50 && child.exitCode === null; i++) {
      try { if ((await nodeFetch(url)).ok) return } catch { /* Local server is starting. */ }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw Error('Disposable PostgREST did not start')
  }, 30_000)
  afterAll(async () => {
    try {
      if (child?.pid && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit'); child.kill(); await exited
      }
    } finally { pg.stop() }
  })
  const read = (mode: 'avatar' | 'workflow' | 'imprenta') => readTabPreviews(ids.site,
    [robot.own, robot.private, robot.other, robot.archived, uuid(999)], mode, new AbortController().signal)

  it('returns only visible same-site parents and children; an empty embed retains its parent', async () => {
    asUser(ids.collaborator)
    const result = await read('avatar')
    expect(result).toHaveLength(2)
    expect(result).toEqual(expect.arrayContaining([
      { instance_id: robot.own, avatar_path: 'visible.png', highlight: false },
      { instance_id: robot.archived, avatar_path: null, highlight: false },
    ]))
    asUser(ids.foreign)
    expect(await read('avatar')).toEqual([])
  })

  it('highlights only after two matching visible nodes of the selected mode', async () => {
    asUser(ids.collaborator)
    for (const mode of ['workflow', 'imprenta'] as const) {
      const results = await read(mode)
      expect(results.find(r => r.instance_id === robot.own)?.highlight).toBe(true)
      expect(results.find(r => r.instance_id === robot.archived)?.highlight).toBe(false)
    }
    asUser(ids.owner)
    expect((await read('workflow')).find(r => r.instance_id === robot.archived)?.highlight).toBe(true)
    expect((await read('imprenta')).find(r => r.instance_id === robot.archived)?.highlight).toBe(false)
  })

  it('stops the Data API node scan after the second match, even on a thousand-node canvas', async () => {
    asUser(ids.collaborator)
    await readTabPreviews(ids.site, [robot.own], 'imprenta', new AbortController().signal)
    const res = await nodeFetch(lastRequest, { headers: { Authorization: authorization,
      Accept: 'application/vnd.pgrst.plan+json; for="application/json"; options=analyze|buffers' } })
    expect(res.status).toBe(200)
    type Plan = { 'Relation Name'?: string; 'Index Name'?: string; 'Actual Rows': number; 'Actual Loops': number; Plans?: Plan[] }
    const flatten = (p: Plan): Plan[] => [p, ...(p.Plans ?? []).flatMap(flatten)]
    const plan = flatten((await res.json())[0].Plan)
    expect(plan).toContainEqual(expect.objectContaining({ 'Index Name': 'assets_instance_image_created_id_idx', 'Actual Rows': 1 }))
    const nodes = plan.filter(p => p['Relation Name'] === 'instance_nodes' && p['Actual Loops'])
    expect(nodes).toEqual([expect.objectContaining({ 'Actual Rows': 2, 'Actual Loops': 1 })])
  })
})