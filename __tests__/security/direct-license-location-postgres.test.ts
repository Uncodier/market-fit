/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { messagesPostgres, messagesPostgresAvailable } from '../chat/messages-lock-postgres-sessions'
import { forwardMigration, installUsageLicensing } from './billing-usage-license-fixture'
import { migration } from './isolated-postgres'
import { startupTrialPrerequisitesAvailable } from './startup-trial-postgres'

const live = messagesPostgresAvailable && startupTrialPrerequisitesAvailable ? describe : describe.skip
live('Direct license location boundary in isolated PostgreSQL', () => {
  const pg = messagesPostgres(), { db } = pg
  beforeAll(() => {
    pg.start(); installUsageLicensing(pg)
    // Install the canonical user-scoped predicate (not a mock) for comparison.
    const scope = migration('20261020030000_location_enforcement_scope.sql')
    db(scope.slice(scope.indexOf('CREATE FUNCTION public.current_user_has_location_restrictions()'), scope.indexOf('REVOKE ALL')))
    db(`CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,
      deleted_at timestamptz,banned_until timestamptz,is_anonymous boolean DEFAULT false)`)
    for (const file of [forwardMigration, '../../../API/supabase/migrations/20261007180001_subscription_checkout_leases.sql',
      '20261220005800_credits_plan_limits.sql', '20261220005900_direct_credit_allowance.sql',
      '20261220010000_stripe_direct_license_records.sql', '20261220010100_direct_license_credit_projection.sql',
      '20261220010200_direct_license_redemption.sql', '20261220010300_direct_license_stripe_lifecycle.sql',
      '20261220010310_credits_billing_plan_check.sql', '20261220010600_direct_license_purchaser_ownership.sql',
      '20261220011500_direct_license_location_access.sql']) db(migration(file))
  }, 60_000)
  afterAll(pg.stop)

  const asUser = (id: string, sql: string) => db(`SET ROLE authenticated; SET request.jwt.claim.sub='${id}'; ${sql}`)
  const service = (sql: string) => db(`SET ROLE service_role; ${sql}`)
  const picker = 'SELECT id FROM list_my_direct_license_sites() ORDER BY id'
  const user = () => {
    const id = randomUUID()
    db(`INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('${id}','${id}@example.test',now())`)
    return id
  }
  const site = (owner: string) => {
    const id = randomUUID()
    db(`INSERT INTO sites(id,user_id,name) VALUES('${id}','${owner}','Test site');
      SELECT initialize_site_billing('${id}'); INSERT INTO settings(site_id) VALUES('${id}')`)
    return id
  }
  const restrictedMember = (id: string, workspace: string, role: string) => db(`
    UPDATE billing SET plan='engine' WHERE site_id='${workspace}';
    WITH member AS (INSERT INTO site_members(site_id,user_id,status,role,created_at)
      VALUES('${workspace}','${id}','active','${role}',now()-interval '3 days') RETURNING site_id,id)
    INSERT INTO site_member_location_restrictions(site_id,site_member_id) SELECT site_id,id FROM member RETURNING site_member_id`)
  const purchase = (id: string, monthly = false) => {
    const k = randomUUID().replaceAll('-', '')
    return service(`SELECT settle_direct_license('${monthly ? 'credits_monthly' : 'engine_lifetime'}','${id}@example.test',
      'cs_test_${k}',${monthly ? `'sub_${k}'` : 'NULL'},'pi_${k}',
      ${monthly ? `now()-interval '1 day',now()+interval '28 days','in_${k}'` : 'NULL,NULL,NULL'},now())`)
  }

  it('hides all managed sites and denies both service redemption paths without hiding personal purchases', () => {
    const actor = user(), other = user(), target = site(actor), foreign = site(other)
    const lifetime = purchase(actor), monthly = purchase(actor, true)
    const args = `'${actor}','${lifetime}','${target}'`
    expect(asUser(actor, picker)).toBe(target)
    const member = restrictedMember(actor, foreign, 'collaborator')
    expect(asUser(actor, picker)).toBe('')
    expect(asUser(other, picker)).toBe(foreign)
    expect(asUser(actor, 'SELECT id FROM list_my_direct_licenses() ORDER BY id').split('\n')).toEqual([lifetime, monthly].sort())
    expect(asUser(other, 'SELECT id FROM list_my_direct_licenses()')).toBe('')
    expect(() => service(`SELECT redeem_direct_license(${args})`)).toThrow(/42501: License unavailable/)
    expect(() => service(`SET request.jwt.claim.sub='${other}'; SELECT redeem_direct_license_checked(${args},NULL,NULL)`))
      .toThrow(/42501: License unavailable/)
    expect(db(`SELECT site_id IS NULL AND purchaser_user_id IS NULL FROM stripe_direct_licenses WHERE id='${lifetime}'`)).toBe('t')
    expect(db(`SELECT plan,direct_license_id FROM billing WHERE site_id='${target}'`)).toBe('commission|')

    db(`DELETE FROM site_member_location_restrictions WHERE site_member_id='${member}'`)
    expect(asUser(actor, picker)).toBe(target)
    expect(service(`SET request.jwt.claim.sub='${other}'; SELECT redeem_direct_license(${args}); SELECT auth.uid()`)).toBe(other)
    db(`INSERT INTO site_member_location_restrictions VALUES('${foreign}','${member}')`)
    expect(() => service(`SELECT deactivate_direct_license(${args})`)).toThrow(/42501: License unavailable/)
    expect(db(`SELECT site_id,purchaser_user_id FROM stripe_direct_licenses WHERE id='${lifetime}'`)).toBe(`${target}|${actor}`)
    expect(db(`SELECT direct_license_id FROM billing WHERE site_id='${target}'`)).toBe(lifetime)
    expect(asUser(actor, `SELECT site_id FROM list_my_direct_licenses() WHERE id='${lifetime}'`)).toBe(target)
    db(`DELETE FROM site_member_location_restrictions WHERE site_member_id='${member}'`)
    service(`SELECT deactivate_direct_license(${args})`)
  })

  it('matches the global role exemption at the exclusion site, including retained exclusions', () => {
    const actor = user(), owner = user(), target = site(actor), foreign = site(owner)
    const member = restrictedMember(actor, foreign, 'admin')
    const check = (restricted: boolean) => {
      expect(asUser(actor, 'SELECT current_user_has_location_restrictions()')).toBe(restricted ? 't' : 'f')
      expect(db(`SELECT direct_license_manager('${target}','${actor}')`)).toBe(restricted ? 'f' : 't')
      expect(asUser(actor, `SELECT EXISTS (SELECT FROM list_my_direct_license_sites() WHERE id='${target}')`)).toBe(restricted ? 'f' : 't')
    }
    check(false) // an active licensed admin is exempt on this site
    db(`UPDATE site_members SET role='collaborator' WHERE id='${member}';
      INSERT INTO site_ownership(site_id,user_id) VALUES('${foreign}','${actor}')`)
    check(false) // secondary owner with an active seat
    db(`UPDATE site_members SET status='inactive' WHERE id='${member}'`)
    check(true) // retained exclusion, despite the ownership row
    db(`UPDATE site_members SET status='active',role='admin' WHERE id='${member}';
      UPDATE billing SET plan='commission' WHERE site_id='${foreign}'`)
    check(true) // active, but no longer licensed for access
    db(`UPDATE sites SET user_id='${actor}' WHERE id='${foreign}'`)
    check(false) // primary owner does not need a member seat
    db(`UPDATE sites SET archived_at=now() WHERE id='${foreign}'`)
    check(true) // no current role on an archived site, even for its owner
  })

  it('honors an access-only admin seat for the location exemption, not for managing that site', () => {
    const actor = user(), target = site(actor), foreign = site(user())
    const member = restrictedMember(actor, foreign, 'admin')
    db(`UPDATE billing SET stripe_customer_id='cus_scope',stripe_subscription_id='sub_scope',subscription_status='canceled',
        auto_renew=false,subscription_end_date=now()-interval '1 day' WHERE site_id='${foreign}';
      INSERT INTO stripe_subscription_invoice_settlements(invoice_id,site_id) VALUES('in_scope','${foreign}');
      INSERT INTO stripe_late_renewal_access(invoice_id,site_id,billing_id,customer_id,subscription_id,charge_id,
        payment_intent_id,plan,period_start,period_end,ended_at,paid_at)
      SELECT 'in_scope',site_id,id,stripe_customer_id,stripe_subscription_id,'ch_scope','pi_scope','engine',
        now()-interval '2 days',now()+interval '1 day',subscription_end_date,now() FROM billing WHERE site_id='${foreign}'`)
    expect(db(`SELECT site_member_has_access_seat('${member}'),site_member_has_effective_license('${member}')`)).toBe('t|f')
    expect(asUser(actor, 'SELECT current_user_has_location_restrictions()')).toBe('f')
    expect(asUser(actor, picker)).toBe(target)
    expect(db(`SELECT direct_license_manager('${target}','${actor}'),direct_license_manager('${foreign}','${actor}')`)).toBe('t|f')
  })

  it('keeps explicit-actor helpers internal and the picker authenticated-only', () => {
    const permissions = (role: string) => db(`SELECT
      has_function_privilege('${role}','list_my_direct_license_sites()','EXECUTE'),
      has_function_privilege('${role}','direct_license_manager(uuid,uuid)','EXECUTE'),
      has_function_privilege('${role}','direct_license_manages_target(uuid,uuid)','EXECUTE'),
      has_function_privilege('${role}','redeem_direct_license(uuid,uuid,uuid)','EXECUTE'),
      has_function_privilege('${role}','deactivate_direct_license(uuid,uuid,uuid)','EXECUTE')`)
    expect(permissions('anon')).toBe('f|f|f|f|f')
    expect(permissions('authenticated')).toBe('t|f|f|f|f')
    expect(permissions('service_role')).toBe('f|f|f|t|t')
    expect(db(`SET ROLE authenticated; ${picker}`)).toBe('')
  })
})
