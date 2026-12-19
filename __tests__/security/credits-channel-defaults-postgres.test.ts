/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { messagesPostgres, messagesPostgresAvailable } from '../chat/messages-lock-postgres-sessions'
import { forwardMigration, installUsageLicensing } from './billing-usage-license-fixture'
import { migration } from './isolated-postgres'
import { startupTrialPrerequisitesAvailable } from './startup-trial-postgres'

const run = messagesPostgresAvailable && startupTrialPrerequisitesAvailable ? describe : describe.skip
const web = { enabled: true, widget: 'storefront' }
const defaults = {
  web, website_chat: null, email: { enabled: true }, whatsapp: { enabled: true },
  voice: { enabled: true }, mailboxes: ['legacy'], future_channel: { arbitrary: true },
  legacy_channels_allowed: true, // A settings key cannot grant the RPC capability.
}

run('Raw billing plan and default channel projection in isolated PostgreSQL', () => {
  const pg = messagesPostgres(), { db } = pg
  const service = (sql: string) => db(`SET ROLE service_role; ${sql}`)
  const read = (site: string) => JSON.parse(service(`SELECT get_site_licensed_resources('${site}')`))
  const settings = (site: string) => db(`SELECT to_jsonb(s) FROM settings s WHERE site_id='${site}'`)
  const seed = () => {
    const site = randomUUID(), actor = randomUUID()
    db(`INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('${actor}','${actor}@example.test',now());
      INSERT INTO sites(id,user_id) VALUES('${site}','${actor}'); SELECT initialize_site_billing('${site}');
      INSERT INTO settings(site_id,channels) VALUES('${site}','${JSON.stringify(defaults)}')`)
    return { site, actor }
  }
  const attach = ({ site, actor }: ReturnType<typeof seed>, sku: string, duration = '28 days') => {
    const key = randomUUID().replaceAll('-', '')
    const subscription = sku === 'credits_monthly'
      ? `'sub_${key}','pi_${key}',now()-interval '1 day',now()+interval '${duration}','in_${key}'`
      : `NULL,'pi_${key}',NULL,NULL,NULL`
    service(`SELECT redeem_direct_license('${actor}',settle_direct_license('${sku}','${actor}@example.test',
      'cs_test_${key}',${subscription},now()),'${site}')`)
    return key
  }

  let monthlySite: string, founderSite: string
  let previousMonthly: ReturnType<typeof read>, previousFounder: ReturnType<typeof read>, previousSettings: string
  beforeAll(() => {
    pg.start(); installUsageLicensing(pg)
    db(`CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,
      deleted_at timestamptz,banned_until timestamptz,is_anonymous boolean DEFAULT false)`)
    for (const file of [forwardMigration, '../../../API/supabase/migrations/20261007180001_subscription_checkout_leases.sql',
      '20261220005800_credits_plan_limits.sql', '20261220005900_direct_credit_allowance.sql',
      '20261220010000_stripe_direct_license_records.sql', '20261220010100_direct_license_credit_projection.sql',
      '20261220010200_direct_license_redemption.sql', '20261220010300_direct_license_stripe_lifecycle.sql',
      '20261220010310_credits_billing_plan_check.sql', '20261220010600_direct_license_purchaser_ownership.sql']) db(migration(file))

    // Compare the complete before/after results on real licensed sites. The
    // service-owned add-on admits exactly one established connection here.
    const monthly = seed(), founder = seed()
    monthlySite = monthly.site; founderSite = founder.site
    attach(monthly, 'credits_monthly'); attach(founder, 'engine_lifetime')
    const channels = { ...defaults, connections: [
      { id: 'explicit', type: 'voice', status: 'active', enabled: true },
      { id: 'over-limit', type: 'whatsapp', status: 'connected', enabled: true },
      { id: 'off', type: 'email', status: 'disabled', enabled: false },
    ] }
    const social = Array.from({ length: 3 }, (_, i) => ({ id: `social-${i}`, isActive: true }))
    db(`UPDATE billing SET addons_count=1 WHERE site_id='${monthlySite}';
      UPDATE settings SET channels='${JSON.stringify(channels)}',social_media='${JSON.stringify(social)}'
      WHERE site_id IN ('${monthlySite}','${founderSite}')`)
    previousMonthly = read(monthlySite); previousFounder = read(founderSite); previousSettings = settings(monthlySite)
    db(migration('20261220012000_credits_licensed_channel_defaults.sql'))
  }, 60_000)
  afterAll(pg.stop)

  it('keeps Web and the exact prior licensed arrays; neither installation nor the read rewrites settings', () => {
    const current = read(monthlySite)
    expect(current).toEqual({ ...previousMonthly, legacy_channels_allowed: false,
      channels: { web, website_chat: null, connections: previousMonthly.channels.connections } })
    expect(current.channels.connections).toMatchObject([
      { id: 'explicit', enabled: true, license_suspended: false },
      { id: 'over-limit', status: 'license_suspended', license_suspended: true },
      { id: 'off', enabled: false, status: 'disabled' },
    ])
    expect(current.social_media).toHaveLength(3)
    expect(current.social_media.every((row: { isActive: boolean }) => row.isActive === true)).toBe(true)
    expect(settings(monthlySite)).toBe(previousSettings)
    expect(read(founderSite)).toEqual({ ...previousFounder, legacy_channels_allowed: true })
  })

  it('blocks fallbacks after natural expiry until the raw billing projection is actually released', () => {
    const account = seed(), { site } = account
    const key = attach(account, 'credits_monthly', '1 second')
    db(`SELECT pg_sleep(greatest(extract(epoch FROM direct_license_period_end-clock_timestamp()),0)+0.02)
      FROM billing WHERE site_id='${site}'`)
    expect(db(`SELECT plan FROM billing WHERE site_id='${site}'`)).toBe('credits')
    expect(read(site)).toEqual({ effective_plan: 'commission', legacy_channels_allowed: false,
      channels: { web, website_chat: null, connections: [] }, social_media: [] })
    service(`SELECT suspend_direct_license('sub_${key}',statement_timestamp())`)
    expect(db(`SELECT plan FROM billing WHERE site_id='${site}'`)).toBe('commission')
    expect(read(site)).toEqual({ effective_plan: 'commission', legacy_channels_allowed: true,
      channels: { ...defaults, connections: [] }, social_media: [] })
    // A replacement externally-managed plan is not restricted by the old license's site_id.
    db(`UPDATE billing SET plan='foundry' WHERE site_id='${site}'`)
    expect(read(site)).toMatchObject({ effective_plan: 'foundry', legacy_channels_allowed: true, channels: defaults })
  })

  it('allows known non-credits raw plans only, without manufacturing Web settings', () => {
    const { site } = seed()
    db(`UPDATE settings SET channels='{"smtp":{"enabled":true},"website_chat":{"enabled":false}}' WHERE site_id='${site}'`)
    for (const plan of ['commission','free','toolbox','engine','foundry','enterprise']) {
      db(`UPDATE billing SET plan='${plan}' WHERE site_id='${site}'`)
      expect(read(site).legacy_channels_allowed).toBe(true)
      expect(read(site).channels.smtp).toEqual({ enabled: true })
    }
    for (const value of ['NULL', "'future_plan'", "'CREDITS'"]) {
      db(`UPDATE billing SET plan=${value} WHERE site_id='${site}'`)
      expect(read(site)).toMatchObject({ legacy_channels_allowed: false })
      expect(read(site).channels).toEqual({ website_chat: { enabled: false }, connections: [] })
    }
  })

  it('preserves NULL for unavailable resources and denies direct browser calls', () => {
    const { site } = seed()
    for (const role of ['anon','authenticated']) {
      expect(() => db(`SET ROLE ${role}; SELECT get_site_licensed_resources('${site}')`)).toThrow(/permission denied/)
    }
    const absent = () => service(`SELECT get_site_licensed_resources('${site}') IS NULL`)
    db(`UPDATE billing SET status='inactive' WHERE site_id='${site}'`); expect(absent()).toBe('t')
    db(`UPDATE sites SET archived_at=now() WHERE id='${site}'; UPDATE billing SET status='active' WHERE site_id='${site}'`)
    expect(absent()).toBe('t')
    db(`UPDATE sites SET archived_at=NULL WHERE id='${site}'; DELETE FROM billing WHERE site_id='${site}'`); expect(absent()).toBe('t')
  })
})