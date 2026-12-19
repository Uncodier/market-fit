/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { captureSql, messagesPostgres, messagesPostgresAvailable } from '../chat/messages-lock-postgres-sessions'
import { forwardMigration, installUsageLicensing } from './billing-usage-license-fixture'
import { startupTrialPrerequisitesAvailable } from './startup-trial-postgres'

const dir = path.resolve(__dirname, '../../supabase/migrations')
const sql = (file: string) => readFileSync(path.resolve(dir, file), 'utf8')
const ownershipMigration = '20261220010600_direct_license_purchaser_ownership.sql'
const isolated = messagesPostgresAvailable && startupTrialPrerequisitesAvailable ? describe : describe.skip
isolated('Direct license purchaser continuity in PostgreSQL', () => {
  const pg = messagesPostgres(), { db } = pg
  const service = (query: string) => db(`SET ROLE service_role; ${query}`)
  const email = () => `${randomUUID()}@example.test`
  const list = (actor: string) => db(`SET ROLE authenticated; SET request.jwt.claim.sub='${actor}'; SELECT id FROM list_my_direct_licenses()`)
  const user = (address: string, confirmed = true) => {
    const uid = randomUUID()
    db(`INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('${uid}','${address}',${confirmed ? 'now()' : 'NULL'})`)
    return uid
  }
  const site = (actor: string) => {
    const id = randomUUID()
    db(`INSERT INTO sites(id,user_id) VALUES('${id}','${actor}'); SELECT initialize_site_billing('${id}'); INSERT INTO settings(site_id) VALUES('${id}')`)
    return id
  }
  const purchase = (address: string, key: string) => service(`SELECT settle_direct_license('engine_lifetime','${address}','cs_test_${key}',
    NULL,'pi_${key}',NULL,NULL,NULL,statement_timestamp())`)
  const redeem = (actor: string, id: string, target: string) => `SELECT redeem_direct_license('${actor}','${id}','${target}')`
  const release = (actor: string, id: string, target: string) => `SELECT deactivate_direct_license('${actor}','${id}','${target}')`
  const pin = (id: string) => service(`SELECT purchaser_user_id FROM stripe_direct_licenses WHERE id='${id}'`)
  const key = () => randomUUID().replaceAll('-', '')
  beforeAll(() => {
    pg.start(); installUsageLicensing(pg); db(sql(forwardMigration))
    db(sql('../../../API/supabase/migrations/20261007180001_subscription_checkout_leases.sql'))
    db(`CREATE TABLE auth.users(id uuid PRIMARY KEY,email text UNIQUE,email_confirmed_at timestamptz,deleted_at timestamptz,
      banned_until timestamptz,is_anonymous boolean DEFAULT false)`)
    for (const file of readdirSync(dir).filter(f => f >= '20261220005900' && f < ownershipMigration && f.endsWith('.sql')).sort()) db(sql(file))
    // A prior redemption has no trustworthy historical Auth ID. Reject the
    // entire upgrade (including the new column) without disturbing coverage.
    const address = email(), actor = user(address), target = site(actor), legacy = purchase(address,key())
    service(redeem(actor,legacy,target)); service(release(actor,legacy,target))
    expect(() => db(sql(ownershipMigration))).toThrow(/direct_license_redeemer_required/)
    expect(list(actor)).toBe(legacy)
    expect(db("SELECT count(*) FROM information_schema.columns WHERE table_name='stripe_direct_licenses' AND column_name='purchaser_user_id'")).toBe('0')
    db(`DELETE FROM stripe_direct_license_payments WHERE license_id='${legacy}'; DELETE FROM stripe_direct_licenses WHERE id='${legacy}'`)
    db(sql(ownershipMigration))
  }, 60_000)
  afterEach(pg.closeClients); afterAll(pg.stop)

  it('leaves checkout, listing and failed activation pending; a successful activation pins only that purchase', () => {
    const address = email(), checkout = key(), id = purchase(address, checkout), pending = purchase(address,key())
    const owner = user(address.toUpperCase(),false), first = site(owner), next = site(owner)
    expect(list(owner)).toBe(''); expect(() => service(redeem(owner,id,first))).toThrow(/42501/)
    db(`UPDATE auth.users SET email_confirmed_at=now() WHERE id='${owner}'`)
    expect(list(owner).split('\n').sort()).toEqual([id,pending].sort()); expect(pin(id)).toBe('')
    db(`UPDATE billing SET plan='foundry' WHERE site_id='${first}'`)
    expect(() => service(redeem(owner,id,first))).toThrow(/CONFLICT/); expect(pin(id)).toBe('')
    db(`UPDATE billing SET plan='commission' WHERE site_id='${first}'`)
    service(redeem(owner,id,first)); expect(pin(id)).toBe(owner); expect(pin(pending)).toBe('')
    db(`UPDATE auth.users SET email='${email()}' WHERE id='${owner}'`)
    const other = user(address), theirs = site(other)
    expect(list(owner)).toBe(id); expect(list(other)).toBe(pending)
    expect(() => service(release(other,id,first))).toThrow(/42501/)
    service(release(owner,id,first)); expect(pin(id)).toBe(owner)
    expect(() => service(redeem(other,id,theirs))).toThrow(/42501/)
    service(redeem(owner,id,next)); expect(purchase(address,checkout)).toBe(id); expect(pin(id)).toBe(owner)
    expect(service(`SELECT purchaser_email FROM stripe_direct_licenses WHERE id='${id}'`)).toBe(address)
  })

  it('preserves monthly ownership independently of subscription and site state', () => {
    const address = email(), actor = user(address), target = site(actor), k = key()
    const settle = `SELECT settle_direct_license('credits_monthly','${address}','cs_test_${k}','sub_${k}','pi_${k}',
      '${new Date(Date.now()-60_000).toISOString()}','${new Date(Date.now()+86_400_000).toISOString()}','in_${k}',statement_timestamp())`
    const id = service(settle)
    expect(list(actor)).toBe(id); expect(pin(id)).toBe(''); service(redeem(actor,id,target))
    db(`UPDATE auth.users SET email='${email()}' WHERE id='${actor}'`)
    const other = user(address)
    service(`SELECT suspend_direct_license('sub_${k}',statement_timestamp())`)
    expect(list(actor)).toBe(id); expect(list(other)).toBe(''); expect(service(settle)).toBe(id)
    expect(() => service(release(actor,id,target))).toThrow(/NONTRANSFERABLE/)
    service(`SELECT revoke_direct_license(NULL,'sub_${k}',NULL)`)
    expect(pin(id)).toBe(actor); expect(list(actor)).toBe(id); expect(list(other)).toBe('')
  })

  it('retains the pin through Auth ineligibility and account deletion', () => {
    const address = email(), actor = user(address), id = purchase(address,key()), target = site(actor)
    service(redeem(actor,id,target))
    for (const change of ["banned_until=now()+interval '1 day'",'is_anonymous=true','email_confirmed_at=NULL','deleted_at=now()']) {
      db(`UPDATE auth.users SET ${change} WHERE id='${actor}'`)
      expect(list(actor)).toBe(''); expect(() => service(release(actor,id,target))).toThrow(/42501/)
      db(`UPDATE auth.users SET banned_until=NULL,is_anonymous=false,email_confirmed_at=now(),deleted_at=NULL WHERE id='${actor}'`)
    }
    service(release(actor,id,target))
    for (const value of ['NULL',`'${randomUUID()}'`]) expect(() => db(`UPDATE stripe_direct_licenses SET purchaser_user_id=${value} WHERE id='${id}'`)).toThrow(/42501/)
    db(`DELETE FROM auth.users WHERE id='${actor}'`)
    expect(pin(id)).toBe(actor); expect(list(user(address))).toBe(''); expect(list(actor)).toBe('')
  })

  it('allows only the first committed claim when two matching actors overlap', async () => {
    const address = email(), first = user(address), second = user(address.toUpperCase()), id = purchase(address,key())
    const a = site(first), b = site(second), one = await pg.open(), two = await pg.open()
    await one.execute(`BEGIN; SET ROLE service_role; ${redeem(first,id,a)}`)
    const later = captureSql(two.execute(`SET ROLE service_role; ${redeem(second,id,b)}`))
    await pg.waitOn(two.pid,one.pid,'row'); await one.execute('COMMIT')
    expect((await later).error).toMatch(/42501/); expect(pin(id)).toBe(first); expect(list(second)).toBe('')
  })

  it('serializes first activation against a concurrent change of the verified checkout address', async () => {
    const address = email(), actor = user(address), id = purchase(address,key()), target = site(actor)
    const auth = await pg.open(), claim = await pg.open()
    await auth.execute(`BEGIN; UPDATE auth.users SET email='${email()}' WHERE id='${actor}'`)
    const result = captureSql(claim.execute(`SET ROLE service_role; ${redeem(actor,id,target)}`))
    await pg.waitOn(claim.pid,auth.pid,'row'); await auth.execute('COMMIT')
    expect((await result).error).toMatch(/42501/); expect(pin(id)).toBe('')
  })
})
