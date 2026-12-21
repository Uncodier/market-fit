/** @jest-environment node */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { messagesPostgres, messagesPostgresAvailable } from '../chat/messages-lock-postgres-sessions'

const live = messagesPostgresAvailable ? describe : describe.skip
live('Shared Lifetime launch inventory', () => {
  const pg = messagesPostgres()
  const { db } = pg
  const reserve = (stage = 0, sku = 'engine_lifetime') =>
    `select reserve_lifetime_launch('${sku}',${stage},'price_${stage}')`
  const status = () => JSON.parse(db('select lifetime_launch_status()'))
  beforeAll(() => {
    pg.start()
    db('create role anon; create role authenticated; create role service_role;')
    db(readFileSync(path.join(process.cwd(), 'supabase/migrations/20261221030000_lifetime_launch.sql'), 'utf8'))
  }, 30000)
  beforeEach(() => db('truncate lifetime_launch_slots'))
  afterEach(pg.closeClients)
  afterAll(pg.stop)

  it('only exposes aggregate status to anonymous buyers', () => {
    expect(db('set role anon; select lifetime_launch_status()')).toContain('sold')
    expect(() => db(`set role anon; ${reserve()}`)).toThrow()
    expect(() => db('set role authenticated; select * from lifetime_launch_slots')).toThrow()
    expect(db(reserve(1))).toBe('')
  })

  it('serializes buyers at the final shared slot, holding without advancing the price', async () => {
    db(`select reserve_lifetime_launch('engine_lifetime',0,'price_0') from generate_series(1,49)`)
    const a = await pg.open(), b = await pg.open()
    await a.execute('begin')
    await a.execute(reserve(0, 'foundry_lifetime'))
    const waiting = b.execute(reserve())
    await pg.waitOn(b.pid, a.pid, 'advisory')
    await a.execute('commit')
    expect(await waiting).toBe('')
    expect(status()).toEqual({ stage: 0, sold: 0, occupied: 50 })
  }, 15000)

  it('does not release a bound slot on time alone or count a failed settlement', () => {
    const id = db(reserve())
    expect(db(`select bind_lifetime_launch('${id}','cs_test_paid',now()+interval '31 minutes')`)).toBe('t')
    db(`update lifetime_launch_slots set deadline=now()-interval '1 hour'`)
    expect(db('select due_lifetime_launch()')).toBe('cs_test_paid')
    expect(status().occupied).toBe(1)
    // This minimal fixture deliberately has no downstream settlement function.
    expect(() => db(`select settle_lifetime_launch('${id}',0,'price_0','engine_lifetime','one@example.test',
      'cs_test_paid','pi_paid',now())`)).toThrow()
    expect(status().sold).toBe(0)
    db(`select expire_lifetime_launch('cs_test_paid')`)
    expect(status().occupied).toBe(0)
  })

  it.each([50,150,500,1000,2000])('advances only on paid capacity at %i', end => {
    db(`insert into lifetime_launch_slots(sku,stage,price_id,checkout_id,paid_at)
      select 'engine_lifetime',0,'price_0','cs_test_'||n,now() from generate_series(1,${end}) n`)
    const stage = [50,150,500,1000,2000].indexOf(end)+1
    expect(status()).toEqual({ stage, sold: end, occupied: end })
    expect(db(reserve(stage-1))).toBe('')
    expect(Boolean(db(reserve(stage)))).toBe(end < 2000)
  })
})