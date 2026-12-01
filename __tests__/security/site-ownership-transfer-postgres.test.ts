/** @jest-environment node */
import { installTransfer } from './site-transfer-postgres'
import { licenseActor, licenseIds as ids, licensePostgres, licensePostgresAvailable, licenseUuid as uuid } from './site-license-postgres'

const pg = licensePostgres()
const transfer = (actor = ids.owner, recipient = ids.member, site = ids.site) =>
  `SELECT public.transfer_site_ownership('${site}','${actor}','${recipient}')`
const service = (sql: string) => pg.call(sql, ids.owner, 'service_role')
const add = (user: string, role = 'collaborator', status = 'active', site = ids.site) => pg.db(`
  INSERT INTO auth.users(id,email) VALUES ('${user}','${user}@example.test') ON CONFLICT DO NOTHING;
  INSERT INTO site_members(site_id,user_id,email,status,role) VALUES ('${site}','${user}','${user}@example.test','${status}','${role}')`)
const state = () => pg.db(`SELECT jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM sites s),
  (SELECT jsonb_agg(to_jsonb(o) ORDER BY site_id) FROM site_ownership o),
  (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM site_members m),
  (SELECT jsonb_agg(to_jsonb(s) ORDER BY site_id) FROM settings s),
  (SELECT count(*) FROM site_transfer_private.approvals))`)
const fail = (sql: string, code: string, role = 'service_role') => {
  const before = state()
  expect(() => pg.db(`\\set VERBOSITY verbose\n${licenseActor(sql, ids.owner, role)}`)).toThrow(new RegExp(code))
  expect(state()).toBe(before)
}

// Socket-only fresh cluster; no database URL, sibling repository or credentials.
;(licensePostgresAvailable ? describe : describe.skip)('site ownership transfer in PostgreSQL', () => {
  beforeAll(() => pg.start(), 30000)
  afterAll(() => pg.stop())
  beforeEach(() => {
    installTransfer(pg)
  })

  it.each([true, false])('transfers exactly one site, retaining admin (existing old membership: %s)', oldMember => {
    add(ids.member); add(uuid(77)); if (oldMember) add(ids.owner, 'owner')
    const targetId = pg.db(`SELECT id FROM site_members WHERE user_id='${ids.member}'`)
    expect(service(transfer())).toBe('t')
    expect(pg.db(`SELECT s.user_id=o.user_id AND s.user_id='${ids.member}' FROM sites s JOIN site_ownership o ON o.site_id=s.id WHERE s.id='${ids.site}'`)).toBe('t')
    expect(pg.db(`SELECT role FROM site_members WHERE id='${targetId}'`)).toBe('owner')
    expect(pg.call(`SELECT current_user_site_role('${ids.site}')`, ids.owner)).toBe('admin')
    expect(pg.call(`SELECT current_user_site_role('${ids.site}')`, ids.member)).toBe('owner')
    expect(pg.db(`SELECT team_members @> '[{"role":"admin","email":"${ids.owner}@example.test"}]'::jsonb FROM settings WHERE site_id='${ids.site}'`)).toBe('t')
    expect(pg.db(`SELECT role FROM site_members WHERE user_id='${uuid(77)}'`)).toBe('collaborator')
    expect(pg.db(`SELECT user_id FROM sites WHERE id='${ids.other}'`)).toBe(ids.foreign)
    expect(pg.db('SELECT count(*) FROM site_transfer_private.approvals')).toBe('0')
    fail(transfer(ids.owner, uuid(77)), '42501')
  })

  it('requires both the service grant and verified service context; rejects raw DML even by service', () => {
    add(ids.member)
    for (const role of ['anon', 'authenticated']) fail(transfer(), '42501', role)
    fail(`SET request.jwt.claims='{"role":"authenticated"}'; ${transfer()}`, '42501')
    for (const role of ['authenticated', 'service_role']) {
      fail(`SET app.transfer_owner='true'; UPDATE sites SET user_id='${ids.member}' WHERE id='${ids.site}'`, '42501', role)
      fail(`INSERT INTO site_transfer_private.approvals VALUES (pg_current_xact_id(),'${ids.site}','${ids.owner}','${ids.member}')`, '42501', role)
    }
    // Normal updates and site creation/mirror sync remain available.
    pg.call(`UPDATE sites SET archived_at=NULL WHERE id='${ids.site}'`)
    pg.call(`INSERT INTO sites(id,user_id) VALUES ('${uuid(52)}','${ids.owner}')`)
    expect(pg.db(`SELECT user_id FROM site_ownership WHERE site_id='${uuid(52)}'`)).toBe(ids.owner)
  })

  it('denies invalid actors, archived/missing sites and ineligible recipients without side effects', () => {
    add(ids.member, 'admin'); add(uuid(21), 'admin', 'pending'); add(uuid(22)); add(uuid(23)); add(uuid(24))
    add(ids.foreign, 'owner', 'active', ids.other)
    pg.db(`UPDATE site_members SET manually_disabled=true WHERE user_id='${uuid(22)}';
      UPDATE site_members SET license_suspended=true WHERE user_id='${uuid(23)}';
      UPDATE sites SET archived_at=now() WHERE id='${ids.other}'`)
    fail(transfer(ids.member, uuid(21)), '42501'); fail(transfer(ids.owner, ids.owner), '22023')
    fail(transfer(ids.foreign, ids.member, ids.other), 'P0002'); fail(transfer(ids.owner, ids.member, uuid(99)), 'P0002')
    fail(`SELECT transfer_site_ownership('${ids.site}',NULL,'${ids.member}')`, '22023')
    for (const user of [uuid(21), uuid(22), uuid(23), ids.foreign]) fail(transfer(ids.owner, user), '22023')
    // Simulate license expiry without a mirror write: an active, unsuspended
    // member without an effective seat must still be rejected.
    pg.db(`CREATE OR REPLACE FUNCTION public.effective_site_plan(s uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'commission'::text $$`)
    fail(transfer(), '22023')
  })

  it('does not overwrite an unrelated co-owner or claim a pending invitation by email', () => {
    add(ids.member)
    pg.db(`UPDATE site_ownership SET user_id='${uuid(44)}' WHERE site_id='${ids.site}'`)
    fail(transfer(uuid(44), ids.member), '42501'); fail(transfer(), '23514')
    pg.db(`UPDATE site_ownership SET user_id='${ids.owner}' WHERE site_id='${ids.site}';
      INSERT INTO site_members(site_id,role,email) VALUES ('${ids.site}','admin','${ids.owner}@example.test')`)
    fail(transfer(), '23514')
  })

  it('rejects never-signed-in, anonymous, banned or deleted Auth accounts even with a licensed membership', () => {
    add(ids.member)
    for (const assignment of ['last_sign_in_at=NULL', 'is_anonymous=true', "banned_until=now()+interval '1 day'", 'deleted_at=now()']) {
      pg.db(`UPDATE auth.users SET ${assignment} WHERE id='${ids.member}'`)
      fail(transfer(), '22023')
      pg.db(`UPDATE auth.users SET last_sign_in_at=now(),is_anonymous=false,banned_until=NULL,deleted_at=NULL WHERE id='${ids.member}'`)
    }
  })

  it('rolls back owner, both member rows, settings and approval if a side-effect trigger fails to sync', () => {
    add(ids.member); add(ids.owner, 'owner')
    pg.db('ALTER TABLE sites DISABLE TRIGGER sync_ownership_on_site_change')
    fail(transfer(), '23514')
  })

  it('never drops the former owner when the licensed seats go to older memberships', () => {
    add(ids.member); for (let i = 51; i <= 55; ++i) add(uuid(i))
    pg.db(`UPDATE billing SET plan='engine' WHERE site_id='${ids.site}'`)
    fail(transfer(), '23514')
  })

  it('serializes competing recipients: only one verified owner request can commit', async () => {
    add(ids.member); add(uuid(77))
    const race = await Promise.allSettled([ids.member, uuid(77)].map(user =>
      pg.concurrent('\\set VERBOSITY verbose\n' + licenseActor(transfer(ids.owner, user), ids.owner, 'service_role'))))
    expect(race.filter(result => result.status === 'fulfilled')).toEqual([{ status: 'fulfilled', value: 't' }])
    expect(race.find(result => result.status === 'rejected')).toMatchObject({ reason: expect.objectContaining({ message: expect.stringContaining('42501') }) })
    expect(pg.db(`SELECT count(*) FROM site_members WHERE role='owner' AND site_id='${ids.site}'`)).toBe('1')
    expect(pg.call(`SELECT current_user_site_role('${ids.site}')`)).toBe('admin')
  })

  it('returns retryable lock contention instead of racing an in-flight recipient edit', async () => {
    add(ids.member)
    const holder = pg.concurrent(`SET application_name='recipient-lock-test'; BEGIN;
      SELECT id FROM site_members WHERE user_id='${ids.member}' FOR UPDATE; SELECT pg_sleep(10); ROLLBACK;`)
      .catch(() => undefined) // The disposable lock holder is terminated below.
    try {
      const waiting = () => pg.db(`SELECT count(*) FROM pg_stat_activity WHERE application_name='recipient-lock-test' AND wait_event='PgSleep'`)
      for (let i = 0; i < 100 && waiting() === '0'; ++i) await new Promise(resolve => setTimeout(resolve, 10))
      expect(waiting()).toBe('1')
      fail(transfer(), '55P03')
    } finally {
      pg.db(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='recipient-lock-test'`)
      await holder
    }
    expect(service(transfer())).toBe('t')
  })
})
