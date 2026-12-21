/** @jest-environment node */
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { messagesPostgres, messagesPostgresAvailable } from '../chat/messages-lock-postgres-sessions'
import { forwardMigration, installUsageLicensing } from './billing-usage-license-fixture'
import { startupTrialPrerequisitesAvailable } from './startup-trial-postgres'

// Socket-only PostgreSQL with real financial, late-coverage, AppSumo, role,
// trigger and debit migrations. No environment DB URL or Stripe API access.
const root = path.resolve(__dirname, '../..')
const migration = (file: string) => readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
const q = (s: string | null) => s === null ? 'NULL' : `'${s.replaceAll("'", "''")}'`
const live = messagesPostgresAvailable && startupTrialPrerequisitesAvailable ? describe : describe.skip
live('Email-bound Stripe licenses in PostgreSQL', () => {
  const pg = messagesPostgres()
  const db = pg.db
  beforeAll(() => {
    pg.start(); installUsageLicensing(pg); db(migration(forwardMigration))
    db(migration('../../../API/supabase/migrations/20261007180001_subscription_checkout_leases.sql'))
    db(`CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,
      banned_until timestamptz,is_anonymous boolean DEFAULT false)`)
    db(`ALTER TABLE public.billing ADD CONSTRAINT billing_plan_check CHECK (plan IN ('commission','engine','foundry','enterprise'))`)
    for (const file of ['20261220005800_credits_plan_limits.sql','20261220005900_direct_credit_allowance.sql','20261220010000_stripe_direct_license_records.sql',
      '20261220010100_direct_license_credit_projection.sql','20261220010200_direct_license_redemption.sql',
      '20261220010300_direct_license_stripe_lifecycle.sql','20261220010310_credits_billing_plan_check.sql',
      '20261221030000_lifetime_launch.sql']) db(migration(file))
  }, 60_000)
  afterEach(pg.closeClients); afterAll(pg.stop)
  const seed = (actor = randomUUID(), site = randomUUID()) => {
    const email = `${actor}@example.test`
    db(`INSERT INTO auth.users VALUES('${actor}','${email}',now(),null,null,false) ON CONFLICT DO NOTHING;
      INSERT INTO sites(id,user_id) VALUES('${site}','${actor}'); SELECT initialize_site_billing('${site}');
      INSERT INTO settings(site_id) VALUES('${site}');
      UPDATE billing SET purchased_credits_available=11,legacy_credits_available=6,account_balance=3 WHERE site_id='${site}';`)
    return { actor, site, email }
  }
  const gen = () => randomUUID().replaceAll('-', '')
  const lifetime = (email: string, key = gen()) => `SELECT settle_direct_license('engine_lifetime',${q(email)},'cs_test_${key}',NULL,
    'pi_${key}',NULL,NULL,NULL,statement_timestamp())`
  const redeem = (actor: string, license: string, site: string) => `SELECT redeem_direct_license('${actor}','${license}','${site}')`
  const deactivate = (actor: string, license: string, site: string) => `SELECT deactivate_direct_license('${actor}','${license}','${site}')`
  const bal = (site: string) => JSON.parse(db(`SELECT json_build_array(effective_site_plan(site_id),plan_credits_available,
    purchased_credits_available,legacy_credits_available,account_balance) FROM billing WHERE site_id='${site}'`))
  const period = (start: number, end: number) => [new Date(start).toISOString(), new Date(end).toISOString()] as const
  const monthly = (email: string, key: string, pay: string, [start, end]: readonly [string,string], observed = 'statement_timestamp()') =>
    `SELECT settle_direct_license('credits_monthly',${q(email)},'cs_test_${key}','sub_${key}','pi_${pay}',
      ${q(start)},${q(end)},'in_${pay}',${observed})`
  const receipt = (key: string) => `SELECT get_direct_license_receipt('cs_test_${key}')`

  it('requires an exact checkout binding and consumes only one slot on replay or refund', () => {
    const key = gen()
    const slot = db(`SELECT reserve_lifetime_launch('engine_lifetime',0,'price_ABC')`)
    const settle = `SELECT settle_lifetime_launch('${slot}',0,'price_ABC','engine_lifetime','${key}@example.test',
      'cs_test_${key}','pi_${key}',statement_timestamp())`
    expect(() => db(settle)).toThrow()
    expect(db(`SELECT bind_lifetime_launch('${slot}','cs_test_${key}',now()+interval '31 minutes')`)).toBe('t')
    expect(() => db(settle.replace('price_ABC','price_XYZ'))).toThrow()
    const license = db(settle)
    expect(license).toMatch(/^[a-f0-9-]{36}$/)
    expect(db(settle)).toBe(license)
    db(`SELECT revoke_direct_license(NULL,NULL,'pi_${key}')`)
    expect(db(settle)).toBe('')
    expect(JSON.parse(db('SELECT lifetime_launch_status()')).sold).toBe(1)
  })

  it('admits five seats and three socials, with no included custom channel or client-granted extras', () => {
    const a=seed(), k=gen(), pay=gen(), now=Date.now()
    const id=db(monthly(a.email,k,pay,period(now-86_400_000,now+86_400_000)))
    db(redeem(a.actor,id,a.site))
    db(`INSERT INTO site_members(site_id,user_id,status) SELECT '${a.site}',gen_random_uuid(),'active' FROM generate_series(1,4)`)
    expect(JSON.parse(db(`SELECT get_site_member_license('${a.site}')`))).toMatchObject({ plan:'credits', current:5, limit:5, requiredPlan:'foundry' })
    expect(() => db(`INSERT INTO site_members(site_id,user_id,status) VALUES('${a.site}',gen_random_uuid(),'pending')`)).toThrow(/MEMBER_LIMIT/)
    const social = Array.from({ length:3 },(_,i) => ({ id:`social-${i}`,isActive:true }))
    const channels = { connections:[{id:'custom',type:'whatsapp',status:'connected'}] }
    db(`UPDATE settings SET social_media=${q(JSON.stringify(social))}, channels=${q(JSON.stringify(channels))} WHERE site_id='${a.site}'`)
    const projection = () => JSON.parse(db(`SELECT get_site_licensed_resources('${a.site}')`))
    expect(projection()).toMatchObject({ effective_plan:'credits', social_media:social.map(() => ({ license_suspended:false })),
      channels:{ connections:[{ license_suspended:true }] } })
    const activate = `SELECT set_site_agent_channel_enabled('${a.site}','custom',true,'${a.actor}')`
    expect(JSON.parse(db(activate))).toMatchObject({ success:false, code:'ACCOUNT_LIMIT' })
    expect(() => db(`SET ROLE authenticated; SET request.jwt.claim.sub='${a.actor}'; UPDATE billing SET addons_count=1 WHERE site_id='${a.site}'`)).toThrow()
    // Server-owned quantity admits an explicit overage, never another seat.
    db(`UPDATE billing SET addons_count=1 WHERE site_id='${a.site}'`)
    expect(db(`SELECT site_plan_credit_allowance('credits',1)=51`)).toBe('t')
    expect(projection().channels.connections[0].license_suspended).toBe(false)
    expect(JSON.parse(db(`SELECT get_site_member_license('${a.site}')`)).limit).toBe(5)
  })

  it('redeems only a verified purchaser managing that site; a move carries spending and preserves protected buckets', () => {
    const a = seed(), other = seed(), b = seed(a.actor), k = gen()
    const id = db(lifetime(` ${a.email.toUpperCase()} `,k))
    expect(db(lifetime(a.email,k))).toBe(id)
    expect(db(receipt(k))).toBe('engine_lifetime')
    expect(() => db(redeem(other.actor,id,other.site))).toThrow(/unavailable/i)
    expect(() => db(redeem(a.actor,id,other.site))).toThrow(/unavailable/i)
    expect(() => db(`SET ROLE authenticated; ${redeem(a.actor,id,a.site)}`)).toThrow(/permission denied/)
    expect(() => db(`SET ROLE anon; ${receipt(k)}`)).toThrow(/permission denied/)
    expect(() => db(`SET ROLE authenticated; SELECT purchaser_email FROM stripe_direct_licenses`)).toThrow(/permission denied/)
    const list = `SET ROLE authenticated; SET request.jwt.claim.sub='${a.actor}'; SELECT id FROM list_my_direct_licenses()`
    expect(db(list)).toBe(id)
    db(`UPDATE auth.users SET email_confirmed_at=NULL WHERE id='${a.actor}'`)
    expect(db(list)).toBe(''); expect(() => db(redeem(a.actor,id,a.site))).toThrow(/unavailable/i)
    db(`UPDATE auth.users SET email_confirmed_at=now() WHERE id='${a.actor}'`)
    db(redeem(a.actor,id,a.site)); expect(bal(a.site)).toEqual(['engine',20,11,6,3])
    db(`SELECT deduct_credits('${a.site}',7.25)`)
    expect(() => db(redeem(a.actor,id,b.site))).toThrow(/unavailable/i)
    db(`${deactivate(a.actor,id,a.site)}; ${redeem(a.actor,id,b.site)}; ${redeem(a.actor,id,b.site)}`)
    expect(() => db(deactivate(a.actor,id,a.site))).toThrow(/SITE_CHANGED/)
    expect(bal(a.site)).toEqual(['commission',0,11,6,3]); expect(bal(b.site)).toEqual(['engine',12.75,11,6,3])
    db(`SELECT renew_site_plan_credits('${b.site}'); SELECT deduct_credits('${b.site}',2.25);
      ${deactivate(a.actor,id,b.site)}; ${redeem(a.actor,id,a.site)}`)
    expect(bal(a.site)).toEqual(['engine',10.5,11,6,3])
    db(`SELECT revoke_direct_license(NULL,NULL,'pi_${k}')`)
    expect(db(lifetime(a.email,k))).toBe(''); expect(db(receipt(k))).toBe(''); expect(bal(a.site)).toEqual(['commission',0,11,6,3])
  })

  it('never displaces paid, AppSumo or leased checkout; ordinary subscriptions fail closed while attached', () => {
    const a=seed(), k=gen(), id=db(lifetime(a.email,k))
    db(`UPDATE billing SET plan='foundry' WHERE site_id='${a.site}'`)
    expect(() => db(redeem(a.actor,id,a.site))).toThrow(/CONFLICT/)
    db(`UPDATE billing SET plan='commission' WHERE site_id='${a.site}'; INSERT INTO partner_licenses(user_id,site_id,status)
      VALUES('${a.actor}','${a.site}','active')`)
    expect(() => db(redeem(a.actor,id,a.site))).toThrow(/CONFLICT/)
    db(`DELETE FROM partner_licenses WHERE site_id='${a.site}'; SELECT claim_site_subscription_checkout('${a.site}')`)
    expect(() => db(redeem(a.actor,id,a.site))).toThrow(/CONFLICT/)
    db(`DELETE FROM site_subscription_checkout_leases WHERE site_id='${a.site}'; ${redeem(a.actor,id,a.site)}`)
    expect(db(`SELECT claim_site_subscription_checkout('${a.site}')->>'state'`)).toBe('direct_license')
    const partner=db(`INSERT INTO partner_licenses(user_id,status,plan_name) VALUES('${a.actor}','active','Engine') RETURNING license_key`)
    expect(() => db(`SELECT apply_site_partner_license('${partner}','${a.site}','${a.actor}')`)).toThrow(/CONFLICT/)
    expect(() => db(`UPDATE billing SET stripe_subscription_id='sub_regular' WHERE site_id='${a.site}'`)).toThrow()
    db(`UPDATE billing SET stripe_customer_id='cus_independent',purchased_credits_available=15 WHERE site_id='${a.site}'`)
    expect(bal(a.site)).toEqual(['engine',20,15,6,3])
  })

  it('serializes replay against a pre-settlement reversal, and competing activations against a real debit', async () => {
    const a = seed(), b = seed(a.actor), k = gen()
    const one = await pg.open(), two = await pg.open()
    await one.execute(`BEGIN; SELECT revoke_direct_license(NULL,NULL,'pi_${k}')`)
    const purchase = two.execute(lifetime(a.email,k)); await pg.waitOn(two.pid,one.pid,'advisory')
    await one.execute('COMMIT'); expect(await purchase).toBe('')
    const id = db(lifetime(a.email)); db(redeem(a.actor,id,a.site))
    await one.execute(`BEGIN; SELECT deduct_credits('${a.site}',17)`)
    const move = two.execute(`BEGIN; ${deactivate(a.actor,id,a.site)}; ${redeem(a.actor,id,b.site)}; COMMIT`)
    await pg.waitOn(two.pid,one.pid,'row'); await one.execute('COMMIT'); await move
    expect(bal(b.site)).toEqual(['engine',3,11,6,3])
  })

  it('holds/replays monthly coverage without refilling; fresh paid periods replace rather than accumulate', () => {
    const a=seed(), b=seed(a.actor), k=gen(), pay=gen(), now=Date.now(), w=period(now-86_400_000,now+86_400_000)
    const sql=monthly(a.email,k,pay,w)
    const id=db(sql); db(redeem(a.actor,id,a.site)); expect(bal(a.site)).toEqual(['credits',50,11,6,3])
    db(`SELECT deduct_credits('${a.site}',38); ${sql}; SELECT renew_site_plan_credits('${a.site}')`)
    expect(bal(a.site)).toEqual(['credits',12,11,6,3])
    expect(() => db(deactivate(a.actor,id,a.site))).toThrow(/NONTRANSFERABLE/)
    expect(() => db(redeem(a.actor,id,b.site))).toThrow(/UNAVAILABLE/)
    db(`SELECT suspend_direct_license('sub_${k}',statement_timestamp())`)
    expect(bal(a.site)).toEqual(['commission',0,11,6,3])
    expect(db(monthly(a.email,k,pay,w,`now()-interval '5 seconds'`))).toBe('')
    db(sql); expect(bal(a.site)).toEqual(['credits',12,11,6,3])
    db(`SELECT revoke_direct_license(NULL,NULL,'pi_${pay}')`)
    expect(db(sql)).toBe(''); expect(bal(a.site)).toEqual(['commission',0,11,6,3])
  })

  it('expires without webhook, refuses stale refills, and never reattaches over a replacement plan', () => {
    const a=seed(), k=gen(), pay=gen(), now=Date.now(), w=period(now-86_400_000,now+2200)
    const id=db(monthly(a.email,k,pay,w)); db(redeem(a.actor,id,a.site)); db(`SELECT deduct_credits('${a.site}',4)`)
    db(`UPDATE billing SET addons_count=1 WHERE site_id='${a.site}';
      UPDATE settings SET channels='{"connections":[{"id":"paid","type":"whatsapp","status":"connected"}]}' WHERE site_id='${a.site}';
      SELECT pg_sleep(greatest(extract(epoch FROM ${q(w[1])}::timestamptz-clock_timestamp()),0)+0.02)`)
    expect(db(`SELECT effective_site_plan('${a.site}')`)).toBe('commission')
    expect(db(`SELECT get_site_licensed_resources('${a.site}')#>>'{channels,connections,0,license_suspended}'`)).toBe('true')
    db(`SELECT renew_site_plan_credits('${a.site}')`)
    expect(bal(a.site)).toEqual(['commission',0,11,6,3])
    expect(() => db(`SELECT reset_site_plan_credit_period('${a.site}',now(),now()+interval '2 weeks',50,'workflow')`)).toThrow(/refill/)
    const receipt2=gen(), sql2=monthly(a.email,k,receipt2,period(now+2200,now+28*86_400_000))
    db(sql2); expect(bal(a.site)).toEqual(['credits',50,11,6,3])
    db(`SELECT deduct_credits('${a.site}',3); SELECT revoke_direct_license(NULL,NULL,'pi_${pay}'); ${sql2}`)
    expect(bal(a.site)).toEqual(['credits',47,11,6,3])
    db(`SELECT suspend_direct_license('sub_${k}',statement_timestamp()); UPDATE billing SET plan='foundry' WHERE site_id='${a.site}'; ${sql2};
      SELECT revoke_direct_license(NULL,'sub_${k}',NULL)`)
    expect(bal(a.site)[0]).toBe('foundry'); expect(db(sql2)).toBe('')
  })

  it('retains spent usage on reactivation; an old model hold cannot restore allowance after transfer', () => {
    const a=seed(), b=seed(a.actor), id=db(lifetime(a.email)), session=randomUUID(), event=randomUUID()
    db(redeem(a.actor,id,a.site)); db(`INSERT INTO harness_sessions VALUES('${session}'); SELECT deduct_credits('${a.site}',3);
      SELECT hold_harness_model_credits('${session}','${a.site}','${event}',9,NULL);
      UPDATE billing SET status='inactive' WHERE site_id='${a.site}'; SELECT renew_site_plan_credits('${a.site}')`)
    expect(bal(a.site)).toEqual(['commission',0,11,6,3])
    db(`UPDATE billing SET status='active' WHERE site_id='${a.site}'; SELECT renew_site_plan_credits('${a.site}')`)
    expect(bal(a.site)).toEqual(['engine',8,11,6,3])
    db(`${deactivate(a.actor,id,a.site)}; ${redeem(a.actor,id,b.site)};
      SELECT finish_harness_model_reservation('${session}','${event}',NULL,NULL,NULL,'predispatch')`)
    expect(bal(b.site)).toEqual(['engine',8,11,6,3]); expect(bal(a.site)).toEqual(['commission',0,11,6,3])
    db(`SELECT renew_site_plan_credits('${b.site}')`); expect(bal(b.site)[1]).toBe(8)
  })

  it('rejects duplicate parallel redemption (and financial writes inside a browser-context definer)', async () => {
    const a=seed(), b=seed(a.actor), id=db(lifetime(a.email))
    const one=await pg.open(), two=await pg.open()
    await one.execute(`BEGIN; ${redeem(a.actor,id,a.site)}`)
    const loser=two.execute(redeem(a.actor,id,b.site)).catch((error:Error) => error.message)
    await pg.waitOn(two.pid,one.pid,'row'); await one.execute('COMMIT'); expect(await loser).toMatch(/UNAVAILABLE/)
    expect(bal(b.site)[0]).toBe('commission'); expect(bal(a.site)[1]).toBe(20)
    db(`CREATE FUNCTION public.test_definer_tamper() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
      UPDATE public.billing SET direct_license_period_end=now() WHERE site_id='${a.site}'; $$`)
    expect(() => db(`SET ROLE authenticated; SET request.jwt.claim.sub='${a.actor}'; SELECT test_definer_tamper()`)).toThrow(/server managed/)
    expect(() => db(`DELETE FROM billing WHERE site_id='${a.site}'`)).toThrow(/linked license/)
  })

  it('rechecks the signed payment identity, observation ordering, and 1:1 invoice/period facts on every settlement', () => {
    const a=seed(), k=gen(), pay=gen(), now=Date.now(), w=period(now-86_400_000,now+27*86_400_000)
    const early=`'${new Date(now-10000).toISOString()}'::timestamptz`, sql=monthly(a.email,k,pay,w)
    db(`SELECT suspend_direct_license('sub_${k}',statement_timestamp())`)
    expect(db(monthly(a.email,k,pay,w,early))).toBe(''); const id=db(sql); db(redeem(a.actor,id,a.site))
    db(`SELECT suspend_direct_license('sub_${k}',${early})`); expect(bal(a.site)[0]).toBe('credits')
    expect(() => db(monthly('foreign@example.test',k,pay,w))).toThrow(/binding mismatch/)
    expect(() => db(monthly(a.email,k,gen(),w))).toThrow(/duplicate key/)
    expect(db(sql)).toBe(id); expect(bal(a.site)[1]).toBe(50)
    db(`SELECT revoke_direct_license(NULL,'sub_${k}',NULL)`); expect(db(sql)).toBe('')
  })

  it('explicitly converts the first site trial; purchased balances and one-site selection remain intact', () => {
    const a=seed(), k=gen(), pay=gen(), now=Date.now(), w=period(now-86_400_000,now+29*86_400_000)
    const id=db(monthly(a.email,k,pay,w)); db(`SELECT start_site_startup_trial('${a.site}','${a.actor}')`)
    expect(db(`SELECT effective_site_plan('${a.site}')`)).toBe('foundry')
    db(redeem(a.actor,id,a.site)); expect(bal(a.site)).toEqual(['credits',50,11,6,3])
    expect(db(`SELECT trial_credits_available=0 AND trial_converted_at IS NOT NULL FROM billing WHERE site_id='${a.site}'`)).toBe('t')
    db(`UPDATE billing SET stripe_customer_id='cus_creditPack' WHERE site_id='${a.site}';
      SELECT suspend_direct_license('sub_${k}',statement_timestamp())`)
    expect(bal(a.site)[0]).toBe('commission')
    db(monthly(a.email,k,pay,w)); expect(bal(a.site)).toEqual(['credits',50,11,6,3])
  })

  it('requires verified exact customer and live matching lease before first attachment to a prior customer', () => {
    const a=seed(), id=db(lifetime(a.email)), checked=(customer:string,token:string) =>
      `SELECT redeem_direct_license_checked('${a.actor}','${id}','${a.site}',${q(customer)},${q(token)})`
    db(`UPDATE billing SET stripe_customer_id='cus_creditPack' WHERE site_id='${a.site}'`)
    expect(() => db(redeem(a.actor,id,a.site))).toThrow(/CUSTOMER_REVIEW/)
    const token=db(`SELECT claim_site_subscription_checkout('${a.site}')->>'token'`)
    expect(() => db(checked('cus_wrong',token))).toThrow(/CUSTOMER_REVIEW/)
    expect(() => db(checked('cus_creditPack',randomUUID()))).toThrow(/CUSTOMER_REVIEW/)
    db(checked('cus_creditPack',token)); expect(bal(a.site)[0]).toBe('engine')
    expect(db(`SELECT count(*) FROM site_subscription_checkout_leases WHERE site_id='${a.site}'`)).toBe('0')
  })
})