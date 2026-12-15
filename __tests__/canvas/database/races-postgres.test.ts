/** @jest-environment node */
import { actorSql, canvasDatabase, command, create, denied, ids, operation, postgresAvailable, site, snapshot } from './fixture'

;(postgresAvailable ? describe : describe.skip)('overlapping Canvas commands on separate PostgreSQL backends', () => {
  const pg = canvasDatabase()
  beforeAll(pg.start, 30000)
  beforeEach(() => { pg.setup(); pg.enable() })
  afterEach(pg.closeClients)
  afterAll(pg.stop)
  async function overlap(a: string, b: string, secondUser = ids.owner) {
    const [one, two] = await Promise.all([pg.open(), pg.open()])
    expect(one.pid).not.toBe(two.pid)
    const first = await one.execute(actorSql(`BEGIN; ${a}`))
    const blocked = two.execute(actorSql(b, secondUser))
    await pg.waitOn(two.pid, one.pid, 'row') // actual pg_blocking_pids + ungranted row/transaction lock
    await one.execute('COMMIT')
    return [JSON.parse(first), JSON.parse(await blocked)]
  }

  it('only one distinct write wins v2; losing and winning outcomes each reconcile to themselves', async () => {
    const id = pg.rpc(create(100)).canvas_id
    const replace = command(101, { action: 'replace', canvas_id: id, expected_version: 1, html: 'winner' })
    const rename = command(102, { action: 'rename', canvas_id: id, expected_version: 1, title: 'loser' })
    const [winner, loser] = await overlap(replace, rename, ids.admin)
    expect(winner).toMatchObject({ saved: true, changed: true, canvas_id: id, version: 2 })
    expect(loser).toEqual({ error: { code: 'version_conflict', current_version: 2 } })
    expect(pg.db('SELECT count(*) FROM canvas_versions')).toBe('2')
    expect(pg.rpc(operation(102), ids.admin)).toEqual(loser)
    pg.rpc(command(103, { action: 'rename', canvas_id: id, expected_version: 2, title: 'newer' }))
    expect(pg.rpc(rename, ids.admin)).toEqual(loser) // not rewritten to current_version:3
    expect(pg.rpc(replace)).toEqual(winner)
    expect(pg.rpc(snapshot(id))).toMatchObject({ html: 'winner', title: 'newer', head_version: 3 })
  })

  it('racing identical creates and clones allocate once, a changed input never gets a second branch', async () => {
    const [first, retry] = await overlap(create(100), create(100))
    expect(first).toEqual(retry)
    const p = { action: 'clone_version', canvas_id: first.canvas_id, version: 1, title: 'Branch' }
    const [branch, again] = await overlap(command(101, p), command(101, p))
    expect(branch).toEqual(again); expect(branch.canvas_id).not.toBe(first.canvas_id)
    const [, mismatch] = await overlap(command(102, p), command(102, { ...p, title: 'Other' }))
    expect(mismatch).toEqual(denied('operation_mismatch'))
    expect(pg.db('SELECT count(*) FROM canvases')).toBe('3')
    expect(pg.db('SELECT count(*) FROM canvas_versions')).toBe('3')
    expect(pg.db('SELECT count(*) FROM canvas_operations')).toBe('3')
  })

  it('reserves site capacity atomically and does not consume a receipt or quota on transaction rollback', async () => {
    pg.rpc(create(100))
    pg.db(`UPDATE canvas_private.site_usage SET canvas_count=9999 WHERE site_id='${site}'`)
    const [one, two] = await overlap(create(101), create(102))
    expect(one).toMatchObject({ saved: true, version: 1 }); expect(two).toEqual(denied('quota_exceeded'))
    expect(pg.rpc(operation(102))).toEqual(two)
    expect(pg.db('SELECT count(*) FROM canvases')).toBe('2')
    const pending = await pg.open()
    await pending.execute(actorSql(`BEGIN; ${command(103, { action: 'rename', canvas_id: one.canvas_id, expected_version: 1, title: 'abort' })}`))
    expect(pg.rpc(operation(103))).toEqual(denied('not_found'))
    await pending.execute('ROLLBACK')
    expect(pg.rpc(operation(103))).toEqual(denied('not_found'))
    expect(pg.rpc(snapshot(one.canvas_id))).toMatchObject({ title: 'First canvas', version: 1 })
    expect(pg.db('SELECT operation_count FROM canvas_private.site_usage')).toBe('3')
  })
})