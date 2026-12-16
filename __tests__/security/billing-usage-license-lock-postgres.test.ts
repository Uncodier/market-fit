/** @jest-environment node */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { captureSql, messagesPostgres, messagesPostgresAvailable } from '../chat/messages-lock-postgres-sessions'
import { forwardMigration, installUsageLicensing } from './billing-usage-license-fixture'
import { startupTrialPrerequisitesAvailable } from './startup-trial-postgres'

// Run in the sibling API + market-fit checkout. No .env, URL or shared DB.
// MESSAGES_TEST_PG_BIN may point to the directory containing initdb/pg_ctl/psql.
jest.setTimeout(30_000)
const live = messagesPostgresAvailable && startupTrialPrerequisitesAvailable ? describe : describe.skip
live('OpenRouter billing with deployed license and financial triggers in PostgreSQL', () => {
  const pg = messagesPostgres()
  beforeAll(() => {
    pg.start()
    installUsageLicensing(pg)
    // A fixture without these immediate FK checks can give a false green:
    // neither the registration nor the debit would hold KEY SHARE on sites.
    expect(pg.db(`SELECT conrelid::regclass FROM pg_constraint
      WHERE contype='f' AND confrelid='public.sites'::regclass AND NOT condeferrable AND convalidated
      AND conrelid IN ('public.openrouter_generation_charges'::regclass,'public.credit_transactions'::regclass)
      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (site_id) REFERENCES sites(id)%' ORDER BY conrelid::regclass::text`))
      .toBe('credit_transactions\nopenrouter_generation_charges')
    // Keep the actual migration intact; do not patch function hashes or use mocks.
    pg.db(readFileSync(path.resolve(__dirname, '../../supabase/migrations', forwardMigration), 'utf8'))
  }, 60_000)
  afterEach(pg.closeClients)
  afterAll(pg.stop)

  const seed = () => {
    const site = randomUUID(), owner = randomUUID()
    pg.db(`INSERT INTO sites(id,user_id) VALUES ('${site}','${owner}');
      SELECT initialize_site_billing('${site}');
      UPDATE billing SET purchased_credits_available=10 WHERE site_id='${site}';
      INSERT INTO settings(site_id) VALUES ('${site}');`)
    return { site, owner }
  }
  const charge = (site: string, event: string, cost = 0.08) =>
    `SET ROLE service_role; SELECT bill_openrouter_generation('${site}','${event}',${cost},'{}')`
  const lockBilling = (site: string) => `BEGIN; SELECT id FROM billing WHERE site_id='${site}' FOR UPDATE`
  const available = (site: string) => Number(pg.db(`SELECT credits_available FROM billing WHERE site_id='${site}'`))
  const assertCharges = (site: string, events: Record<string, number>) => {
    // Assert provider receipts AND actual debits: either alone can look correct
    // if one event was duplicated/dropped, or a 'pending' receipt was committed.
    const expected = Object.entries(events).sort(([a], [b]) => a.localeCompare(b))
    const rows = (sql: string) => pg.db(sql).split('\n').map(line => JSON.parse(line))
    expect(rows(`SELECT json_build_array(event_id,amount,state,result->'success')
      FROM openrouter_generation_charges WHERE site_id='${site}' ORDER BY event_id`))
      .toEqual(expected.map(([id, amt]) => [id, amt, 'charged', true]))
    expect(rows(`SELECT json_build_array(metadata->>'generation_id',amount) FROM credit_transactions
      WHERE site_id='${site}' AND transaction_type='assistant_tokens' ORDER BY metadata->>'generation_id'`))
      .toEqual(expected.map(([id, amt]) => [id, -amt]))
    const sum = Object.values(events).reduce((a, b) => a + b, 0)
    expect(JSON.parse(pg.db(`SELECT json_build_array(credits_used,monthly_credits_used,
      credits_available=trial_credits_available+plan_credits_available+legacy_credits_available+purchased_credits_available)
      FROM billing WHERE site_id='${site}'`))).toEqual([sum, sum, true])
  }

  it('settles distinct event IDs overlapping on the same billing row without retrying either call', async () => {
    const { site } = seed(), before = available(site)
    const [a, b] = await Promise.all([pg.open(), pg.open()])
    // Early row acquisition controls only scheduling. B's real RPC inserts its
    // FK-backed event then waits on A's billing tuple. A now calls the same RPC
    // for a DIFFERENT event. A sites FOR UPDATE upgrade used to close a cycle.
    await a.execute(lockBilling(site))
    const second = captureSql(b.execute(charge(site, 'b', 0.12)))
    await pg.waitOn(b.pid, a.pid, 'row')
    expect(JSON.parse(await a.execute(charge(site, 'a')))).toMatchObject({ success: true, charged: 0.1 })
    await a.execute('COMMIT')
    const result = await second
    expect(result.error).toBe(''); expect(JSON.parse(result.output)).toMatchObject({ success: true, charged: 0.15 })
    assertCharges(site, { a: 0.1, b: 0.15 })
    expect(available(site)).toBe(before - 0.25)
  })

  it('returns the same committed receipt to an overlapping retry and spends only once', async () => {
    const { site } = seed(), before = available(site)
    const [a, b] = await Promise.all([pg.open(), pg.open()])
    const sql = charge(site, 'repeat')
    const first = JSON.parse(await a.execute(`BEGIN; ${sql}`))
    const retry = captureSql(b.execute(sql))
    await pg.waitOn(b.pid, a.pid, 'advisory')
    await a.execute('COMMIT')
    const result = await retry
    expect(result.error).toBe(''); expect(JSON.parse(result.output)).toEqual(first)
    expect(first).toMatchObject({ success: true, charged: 0.1 })
    assertCharges(site, { repeat: 0.1 })
    expect(available(site)).toBe(before - 0.1)
  })

  it('keeps a real plan downgrade and its stored seat projection atomic with an overlapping charge', async () => {
    const { site } = seed()
    pg.db(`UPDATE billing SET plan='foundry' WHERE site_id='${site}';
      INSERT INTO site_members(site_id,user_id,status,role,email) VALUES ('${site}','${randomUUID()}','active','admin','member@example.test')`)
    const projection = () => pg.db(`SELECT effective_site_plan(site_id),license_suspended FROM site_members WHERE site_id='${site}'`)
    expect(projection()).toBe('foundry|f')
    const [plan, usage] = await Promise.all([pg.open(), pg.open()])
    await plan.execute(lockBilling(site))
    const billed = captureSql(usage.execute(charge(site, 'mixed')))
    await pg.waitOn(usage.pid, plan.pid, 'row')
    // No explicit lock on sites in either backend. The real charge's event FK
    // has KEY SHARE while the two billing triggers and member mirror run.
    await plan.execute(`UPDATE billing SET plan='commission' WHERE site_id='${site}'; COMMIT`)
    const result = await billed
    expect(result.error).toBe(''); expect(JSON.parse(result.output)).toMatchObject({ success: true, charged: 0.1 })
    expect(projection()).toBe('commission|t')
    assertCharges(site, { mixed: 0.1 })
  })

  it('allows trial activation with a charge queued on its billing row; the debit sees the new trial', async () => {
    const { site, owner } = seed()
    const [trial, usage] = await Promise.all([pg.open(), pg.open()])
    await trial.execute(lockBilling(site))
    const billed = captureSql(usage.execute(charge(site, 'trial')))
    await pg.waitOn(usage.pid, trial.pid, 'row')
    expect(JSON.parse(await trial.execute(`SET ROLE service_role; SELECT start_site_startup_trial('${site}','${owner}')`)))
      .toMatchObject({ success: true, outcome: 'started', credits_remaining: 50 })
    await trial.execute('COMMIT')
    const result = await billed
    expect(result.error).toBe(''); expect(JSON.parse(result.output)).toMatchObject({ success: true, charged: 0.1 })
    assertCharges(site, { trial: 0.1 })
    expect(JSON.parse(pg.db(`SELECT json_build_array(effective_site_plan(site_id),trial_credits_available)
      FROM billing WHERE site_id='${site}'`))).toEqual(['foundry', 49.9])
  })

  it.each(['initialize', 'partner'])('lazy plan expiry in a charge does not invert the %s writer locks', async writer => {
    const { site, owner } = seed(), key = randomUUID(), event = `expired-${writer}`
    pg.db(`UPDATE billing SET plan='foundry',stripe_customer_id='cus_old',stripe_subscription_id='sub_old',
      subscription_status='active' WHERE site_id='${site}';
      UPDATE billing SET paid_subscription_period_start=now()-interval '32 days',paid_subscription_period_end=now()-interval '1 day',
        paid_subscription_invoice_id='in_Old',paid_subscription_plan='foundry',paid_subscription_addons_count=0,
        paid_subscription_paid_at=now()-interval '32 days' WHERE site_id='${site}';`)
    const balance = pg.db(`SELECT id,purchased_credits_available,credits_available FROM billing WHERE site_id='${site}'`)
    const [billingId, bought, total] = balance.split('|')
    expect([Number(bought), Number(total)]).toEqual([10, 10])
    if (writer === 'partner') pg.db(`INSERT INTO partner_licenses (license_key,user_id,status,plan_name)
      VALUES ('${key}','${owner}','active','foundry')`)
    const sql = writer === 'partner' ? `apply_site_partner_license('${key}','${site}','${owner}')` : `initialize_site_billing('${site}')`
    const [usage, other] = await Promise.all([pg.open(), pg.open()])
    await usage.execute(lockBilling(site))
    const pending = captureSql(other.execute(`SET ROLE service_role; SELECT ${sql}`))
    await pg.waitOn(other.pid, usage.pid, 'row')
    // This is NOT pure usage: renew_site_plan_credits makes the stored tier
    // commission. The other writer cannot own the license lock while queued.
    const value = JSON.parse(await usage.execute(charge(site, event)))
    await usage.execute('COMMIT')
    expect(value).toMatchObject({ success: true, charged: 0.1, remaining: 9.9, total_available: 9.9 })
    const result = await pending
    if (writer === 'partner') {
      expect(result.error).toMatch(/P0001: PARTNER_STRIPE_CONFLICT/)
      expect(pg.db(`SELECT status, site_id IS NULL FROM partner_licenses WHERE license_key='${key}'`)).toBe('active|t')
    } else {
      expect(result.error).toBe('')
      expect(JSON.parse(result.output)).toEqual({ success: true, outcome: 'already_initialized', credits_granted: 0,
        billing_id: billingId, credits_available: 9.9 })
    }
    assertCharges(site, { [event]: 0.1 })
    expect(JSON.parse(pg.db(`SELECT json_build_array(plan,purchased_credits_available,plan_credits_available,account_balance)
      FROM billing WHERE site_id='${site}'`))).toEqual(['commission', 9.9, 0, 0])
    expect(pg.db(`SELECT count(*) FROM payments WHERE site_id='${site}' AND payment_method='initial_credit'`)).toBe('1')
  })

  it('preserves first issuance and grants one allowance when two initializers overlap', async () => {
    const site = randomUUID()
    pg.db(`INSERT INTO sites(id,user_id) VALUES ('${site}','${randomUUID()}')`)
    const [one, two] = await Promise.all([pg.open(), pg.open()])
    const initialize = `SET ROLE service_role; SELECT initialize_site_billing('${site}')`
    const first = JSON.parse(await one.execute(`BEGIN; ${initialize}`))
    const retry = captureSql(two.execute(initialize))
    await pg.waitOn(two.pid, one.pid, 'row')
    await one.execute('COMMIT')
    const result = await retry
    const allowance = Number(pg.db("SELECT site_plan_credit_allowance('commission',0)"))
    expect(result.error).toBe('')
    expect(first).toMatchObject({ success: true, outcome: 'initialized', credits_granted: allowance, credits_available: allowance })
    expect(JSON.parse(result.output)).toEqual({ ...first, outcome: 'already_initialized', credits_granted: 0 })
    expect(Number(pg.db(`SELECT credits_available FROM billing WHERE site_id='${site}'`))).toBe(allowance)
    expect(pg.db(`SELECT count(*) FROM payments WHERE site_id='${site}' AND payment_method='initial_credit'`)).toBe('1')
  })

  it('usage commits through a held site writer lock; a true coverage change waits for it', async () => {
    const { site } = seed()
    const [holder, usage, plan] = await Promise.all([pg.open(), pg.open(), pg.open()])
    // A compatible KEY SHARE from the actual FKs is fine; trying to take the
    // license lock (BEFORE or AFTER) is not. Never release it to let usage pass.
    await holder.execute(`BEGIN; UPDATE sites SET archived_at=now() WHERE id='${site}'`)
    expect(JSON.parse(await usage.execute(`SET lock_timeout='2s'; ${charge(site, 'unblocked')}`)))
      .toMatchObject({ success: true, charged: 0.1 })
    assertCharges(site, { unblocked: 0.1 })
    const update = captureSql(plan.execute(`UPDATE billing SET stripe_customer_id='cus_rebind' WHERE site_id='${site}'`))
    await pg.waitOn(plan.pid, holder.pid, 'row')
    await holder.execute('COMMIT')
    expect((await update).error).toBe('')
    expect(pg.db(`SELECT b.stripe_customer_id,s.archived_at IS NOT NULL FROM billing b JOIN sites s ON s.id=b.site_id
      WHERE s.id='${site}'`)).toBe('cus_rebind|t')
  })
})
