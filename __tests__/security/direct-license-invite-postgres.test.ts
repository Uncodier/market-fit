/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { messagesPostgres, messagesPostgresAvailable } from '../chat/messages-lock-postgres-sessions'
import { forwardMigration, installUsageLicensing } from './billing-usage-license-fixture'
import { startupTrialPrerequisitesAvailable } from './startup-trial-postgres'

const migration = (file: string) => readFileSync(path.resolve(__dirname, '../../supabase/migrations', file), 'utf8')
const live = messagesPostgresAvailable && startupTrialPrerequisitesAvailable ? describe : describe.skip
live('Stripe paid license invite outbox in socket-only PostgreSQL', () => {
  const pg = messagesPostgres(), { db } = pg
  const service = (query: string) => db(`SET ROLE service_role; ${query}`)
  const email = () => `${randomUUID()}@example.test`
  const key = () => randomUUID().replaceAll('-', '')
  const purchase = (address: string, k = key()) => service(`SELECT settle_direct_license('engine_lifetime','${address}',
    'cs_test_${k}',NULL,'pi_${k}',NULL,NULL,NULL,statement_timestamp())`)
  const claimSql = (id: string, address: string, attempt: string) =>
    `SELECT claim_direct_license_invite('${id}','${address}','${attempt}')->>'action'`
  const claim = (id: string, address: string, attempt = randomUUID()) => service(claimSql(id,address,attempt))
  const finish = (id: string, attempt: string, result: string) => service(`SELECT finish_direct_license_invite('${id}','${attempt}','${result}')`)
  const state = (id: string) => service(`SELECT state || ':' || attempts FROM direct_license_invites WHERE license_id='${id}'`)
  const due = (id: string) => service(`SELECT count(*) FROM due_direct_license_invites() WHERE license_id='${id}'`)
  const advance = (id: string) => db(`UPDATE direct_license_invites SET next_check_at=now()-interval '1s' WHERE license_id='${id}'`)
  const register = (address: string, confirmed: boolean) => db(`INSERT INTO auth.users(id,email,email_confirmed_at)
    VALUES (gen_random_uuid(),'${address}',${confirmed ? 'now()' : 'NULL'}) RETURNING id`)

  beforeAll(() => {
    pg.start(); installUsageLicensing(pg); db(migration(forwardMigration))
    db(migration('../../../API/supabase/migrations/20261007180001_subscription_checkout_leases.sql'))
    db(`CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,
      banned_until timestamptz,is_anonymous boolean DEFAULT false)`)
    for (const file of ['20261220005900_direct_credit_allowance.sql','20261220010000_stripe_direct_license_records.sql',
      '20261220010100_direct_license_credit_projection.sql','20261220010200_direct_license_redemption.sql',
      '20261220010300_direct_license_stripe_lifecycle.sql','20261220010600_direct_license_purchaser_ownership.sql']) db(migration(file))
    const oldAddress = email(), old = purchase(oldAddress)
    db(migration('20261220010800_direct_license_invitation_outbox.sql'))
    expect(claim(old,oldAddress)).toBe('done'); expect(state(old)).toBe('') // Do not mass-mail preexisting records.
  }, 60_000)
  afterEach(pg.closeClients); afterAll(pg.stop)

  it('journals exactly once after real settlement, even on replay; a failed transaction does not enqueue', () => {
    const address = email(), k = key(), id = purchase(address,k)
    expect(purchase(address,k)).toBe(id); expect(state(id)).toBe('pending:0'); expect(due(id)).toBe('1')
    const count = db('SELECT count(*) FROM direct_license_invites')
    expect(() => service(`SELECT settle_direct_license('engine_lifetime','${address}','cs_test_${key()}',NULL,
      'pi_${k}',NULL,NULL,NULL,statement_timestamp())`)).toThrow(/Payment evidence mismatch/)
    expect(db('SELECT count(*) FROM direct_license_invites')).toBe(count)
    expect(() => claim(id,email())).toThrow(/binding/)
    expect(() => claim(randomUUID(),address)).toThrow(/binding/)
    db(`DELETE FROM stripe_direct_license_payments WHERE license_id='${id}'`)
    expect(() => claim(id,address)).toThrow(/evidence/); expect(state(id)).toBe('pending:0')
    purchase(address,k)
    const attempt = randomUUID()
    expect(claim(id,address.toUpperCase(),attempt)).toBe('send'); expect(claim(id,address)).toBe('wait')
    expect(finish(id,randomUUID(),'accepted')).toBe('f'); expect(finish(id,attempt,'accepted')).toBe('t')
    expect(claim(id,address)).toBe('done'); expect(state(id)).toBe('accepted:1')
  })

  it.each([true,false])('requires independent verification and never creates another existing account (verified: %s)', confirmed => {
    const address = email(), id = purchase(address), actor = register(address.toUpperCase(),confirmed)
    expect(claim(id,address)).toBe('done'); expect(state(id)).toBe('existing_account:0')
    const list = `SET ROLE authenticated; SET request.jwt.claim.sub='${actor}'; SELECT id FROM list_my_direct_licenses()`
    expect(db(list)).toBe(confirmed ? id : '')
    db(`UPDATE auth.users SET email_confirmed_at=now() WHERE id='${actor}'`); expect(db(list)).toBe(id)
  })

  it('does not invite the former address of a redeemed purchase or a refunded purchase', () => {
    const address = email(), actor = register(address,true), k = key(), id = purchase(address,k), site = randomUUID()
    db(`INSERT INTO sites(id,user_id) VALUES('${site}','${actor}'); SELECT initialize_site_billing('${site}'); INSERT INTO settings(site_id) VALUES('${site}')`)
    service(`SELECT redeem_direct_license('${actor}','${id}','${site}'); SELECT deactivate_direct_license('${actor}','${id}','${site}')`)
    db(`UPDATE auth.users SET email='${email()}' WHERE id='${actor}'`)
    expect(purchase(address,k)).toBe(id); expect(claim(id,address)).toBe('done'); expect(state(id)).toBe('not_needed:0')
    const k2 = key(), second = purchase(address,k2)
    service(`SELECT revoke_direct_license(NULL,NULL,'pi_${k2}')`)
    expect(claim(second,address)).toBe('done'); expect(state(second)).toBe('not_needed:0')
  })

  it('serializes two distinct purchases for one mailbox; retries known rejections with a fresh claim', async () => {
    const address = email(), first = purchase(address), second = purchase(address), a = randomUUID(), b = randomUUID()
    const one = await pg.open(), two = await pg.open()
    expect(await one.execute(`BEGIN; SET ROLE service_role; ${claimSql(first,address,a)}`)).toBe('send')
    const secondClaim = two.execute(`SET ROLE service_role; ${claimSql(second,address,b)}`)
    await pg.waitOn(two.pid,one.pid,'advisory'); await one.execute('COMMIT'); expect(await secondClaim).toBe('wait')
    expect(finish(first,a,'retry')).toBe('t'); expect(claim(first,address)).toBe('wait'); advance(first)
    expect(claim(first,address,b)).toBe('send'); expect(finish(first,a,'accepted')).toBe('f'); expect(state(first)).toBe('sending:2')
    register(address,false); expect(finish(first,b,'accepted')).toBe('t'); expect(claim(second,address)).toBe('done')
  })

  it('holds suspended/expired monthly attempts without mailing, then sends only once across renewed periods', () => {
    const address = email(), k = key(), now = Date.now()
    const paid = (pi: string, start: number, end: number) => service(`SELECT settle_direct_license('credits_monthly','${address}',
      'cs_test_${k}','sub_${k}','pi_${pi}','${new Date(start).toISOString()}','${new Date(end).toISOString()}','in_${pi}',now())`)
    const pi = key(), id = paid(pi, now-60_000, now+2_000)
    service(`SELECT suspend_direct_license('sub_${k}',now())`)
    expect(claim(id,address)).toBe('done'); expect(due(id)).toBe('0'); expect(state(id)).toBe('pending:0')
    paid(pi,now-60_000,now+2_000)
    db(`SELECT pg_sleep(greatest(0, extract(epoch FROM '${new Date(now+2_000).toISOString()}'::timestamptz-clock_timestamp()))+0.02)`)
    expect(claim(id,address)).toBe('done'); expect(due(id)).toBe('0')
    const nextPi = key(), end = now+14*86_400_000
    expect(paid(nextPi,now+2_000,end)).toBe(id)
    const a = randomUUID(); expect(claim(id,address,a)).toBe('send'); expect(finish(id,a,'accepted')).toBe('t')
    paid(nextPi,now+2_000,end); expect(claim(id,address)).toBe('done'); expect(state(id)).toBe('accepted:1')
  })

  it('lost provider replies are reconciled privately; absence of an Auth row does not authorize resending', () => {
    const address = email(), id = purchase(address), attempt = randomUUID()
    expect(claim(id,address,attempt)).toBe('send'); advance(id)
    expect(claim(id,address)).toBe('review'); expect(state(id)).toBe('review:1'); expect(due(id)).toBe('0')
    expect(claim(id,address)).toBe('review'); expect(finish(id,randomUUID(),'accepted')).toBe('f')
    register(address,false); expect(claim(id,address)).toBe('done'); expect(state(id)).toBe('existing_account:1')
  })

  it('denies browser discovery, claims, settlement of send attempts and direct table modification', () => {
    const address = email(), id = purchase(address), attempt = randomUUID()
    for (const role of ['anon','authenticated']) {
      for (const query of ['SELECT * FROM direct_license_invites','SELECT * FROM due_direct_license_invites()',
        claimSql(id,address,attempt),`SELECT finish_direct_license_invite('${id}','${attempt}','accepted')`]) {
        expect(() => db(`SET ROLE ${role}; ${query}`)).toThrow(/permission denied/)
      }
    }
    expect(() => service(`UPDATE direct_license_invites SET state='pending'`)).toThrow(/permission denied/)
  })
})