/** @jest-environment node */
import { licenseActor, licenseIds as ids, licensePostgres, licensePostgresAvailable, licenseUuid as uuid } from './site-license-postgres'
import { installTransfer, migration } from './site-transfer-postgres'

const pg = licensePostgres()
const { site, owner, member, foreign } = ids
const email = 'recipient@example.test'
const req = (to = email, by = owner) => `SELECT request_site_ownership_transfer('${site}','${by}','${to}')`
const cancel = (by = owner) => `SELECT cancel_site_ownership_transfer('${site}','${by}')`
const accept = (id: string) => `SELECT accept_site_ownership_transfer('${id}')`
const preview = (id: string) => `SELECT read_site_ownership_invitation('${id}')`
const service = (sql: string) => pg.call(sql, owner, 'service_role')
const invite = (to = email) => {
  const result = JSON.parse(service(req(to)))
  expect(result).toEqual({ status: 'invitation_required', invitationId: expect.stringMatching(/^[0-9a-f-]{36}$/) })
  return String(result.invitationId)
}
const account = (confirmed = true) => pg.db(`INSERT INTO auth.users(id,email,email_confirmed_at,last_sign_in_at)
  VALUES ('${member}','Recipient@Example.Test',${confirmed ? 'now()' : 'NULL'},NULL)`)
const fail = (sql: string, code: string, user = member, role = 'authenticated') =>
  expect(() => pg.db('\\set VERBOSITY verbose\n' + licenseActor(sql, user, role))).toThrow(new RegExp(code))
const add = (user: string) => pg.db(`INSERT INTO site_members(site_id,user_id,email,role,status)
  VALUES ('${site}','${user}','${user}@example.test','collaborator','active')`)
const state = () => pg.db(`SELECT jsonb_build_array((SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM sites s),
  (SELECT jsonb_agg(to_jsonb(o) ORDER BY site_id) FROM site_ownership o), (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM site_members m),
  (SELECT jsonb_agg(to_jsonb(v) ORDER BY id) FROM settings v), (SELECT jsonb_agg(to_jsonb(i)) FROM site_transfer_private.invitations i),
  (SELECT count(*) FROM site_transfer_private.approvals))`)

;(licensePostgresAvailable ? describe : describe.skip)('email ownership transfer (socket-only PostgreSQL)', () => {
  beforeAll(() => pg.start(), 30000)
  afterAll(() => pg.stop())
  beforeEach(() => {
    installTransfer(pg)
    pg.db(`ALTER TABLE auth.users ADD COLUMN email_confirmed_at timestamptz;
      UPDATE auth.users SET email_confirmed_at=now(); ALTER TABLE sites ADD COLUMN name text NOT NULL DEFAULT 'Example site';
      CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
        SELECT coalesce(nullif(current_setting('request.jwt.claim.role',true),''),auth.jwt()->>'role') $$;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),auth.jwt()->>'sub')::uuid $$;`)
    pg.db(migration('20261201220000_site_ownership_email_transfer'))
    pg.db(migration('20261207231100_site_ownership_invitation_status'))
  })

  it('returns only the current primary owner’s unexpired invitation timestamp', () => {
    const expiry = `SELECT read_site_ownership_invitation_expiry('${site}')`
    expect(pg.call(expiry)).toBe('')
    invite(); account()
    pg.db(`INSERT INTO site_members(site_id,user_id,email,role,status)
      VALUES ('${site}','${member}','${email}','admin','active')`)
    expect(pg.call(expiry)).toBe(pg.db(`SELECT expires_at FROM site_transfer_private.invitations WHERE site_id='${site}'`))
    expect(pg.call(expiry, member)).toBe('')
    expect(pg.call(expiry, foreign)).toBe('')
    fail(expiry, '42501', owner, 'anon')
    fail(expiry, '42501', owner, 'service_role')
    pg.db(`UPDATE site_transfer_private.invitations SET expires_at=now() WHERE site_id='${site}'`)
    expect(pg.call(expiry)).toBe('')
    invite()
    expect(service(cancel())).toBe('t')
    expect(pg.call(expiry)).toBe('')
  })

  it('resolves a confirmed external account by canonical email, not sign-in history; retains admin at exact capacity', () => {
    account(); for (let n = 21; n <= 23; n++) add(uuid(n))
    pg.db(`UPDATE billing SET plan='engine' WHERE site_id='${site}'`)
    expect(JSON.parse(service(req(' ReCiPiEnT@Example.test ')))).toEqual({ status: 'transferred', newOwnerId: member })
    expect(pg.call(`SELECT current_user_site_role('${site}')`, member)).toBe('owner')
    expect(pg.call(`SELECT current_user_site_role('${site}')`, owner)).toBe('admin')
    expect(pg.db(`SELECT count(*) FROM site_members WHERE NOT license_suspended AND site_id='${site}'`)).toBe('5')
    expect(pg.db(`SELECT user_id FROM site_ownership WHERE site_id='${site}'`)).toBe(member)
    expect(pg.db(`SELECT user_id FROM sites WHERE id='${ids.other}'`)).toBe(foreign)
    fail(req('another@example.test'), '42501', owner, 'service_role')
  })

  it('can promote a pending unbound team invitation at full capacity without claiming another identity', () => {
    account(); for (let n = 21; n <= 23; n++) add(uuid(n))
    pg.db(`INSERT INTO site_members(site_id,email,role,status) VALUES ('${site}','RECIPIENT@example.test','admin','pending');
      UPDATE billing SET plan='engine' WHERE site_id='${site}'`)
    expect(JSON.parse(service(req())).newOwnerId).toBe(member)
    expect(pg.db(`SELECT role||':'||status FROM site_members WHERE email='RECIPIENT@example.test' AND user_id='${member}'`)).toBe('owner:active')
  })

  it('keeps intent and all workspace state on capacity failure, including a displaced unrelated member', () => {
    const id = invite(); account(); add(owner) // Former owner's row is the oldest; reranking could keep it at others' expense.
    for (let n = 21; n <= 24; n++) add(uuid(n))
    pg.db(`UPDATE billing SET plan='engine' WHERE site_id='${site}'`)
    const original = state(); fail(accept(id), '23514'); expect(state()).toBe(original)
    pg.db(`UPDATE billing SET plan='enterprise' WHERE site_id='${site}'`)
    expect(pg.call(accept(id), member)).toBe(site)
  })

  it('rotates even a now-confirmed invite, binds to live email, and consumes once under concurrent accept', async () => {
    account(false); const old = invite(); fail(accept(old), 'P0002')
    pg.db(`UPDATE auth.users SET email_confirmed_at=now() WHERE id='${member}'`)
    const id = invite('RECIPIENT@example.test'); expect(old).not.toBe(id); fail(accept(old), 'P0002')
    expect(pg.call(preview(id), member)).toBe('Example site'); fail(preview(id), 'P0002', foreign)
    fail(accept(id), 'P0002', foreign)
    pg.db(`UPDATE auth.users SET email='changed@example.test' WHERE id='${member}'`)
    fail(`SET request.jwt.claims='{"role":"authenticated","sub":"${member}","email":"${email}"}'; ${accept(id)}`, 'P0002')
    pg.db(`UPDATE auth.users SET email='${email}' WHERE id='${member}'`)
    const race = await Promise.allSettled([1, 2].map(() => pg.concurrent('\\set VERBOSITY verbose\n' + licenseActor(accept(id), member))))
    expect(race.filter(r => r.status === 'fulfilled')).toEqual([{ status: 'fulfilled', value: site }])
    expect(race.find(r => r.status === 'rejected')).toMatchObject({ reason: expect.objectContaining({ message: expect.stringContaining('P0002') }) })
    fail(accept(id), 'P0002'); fail(preview(id), 'P0002')
  })

  it('rechecks both SQL privileges and claims; never elevates the recipient JWT or leaves state in the caller', () => {
    const id = invite(); account()
    for (const role of ['anon','authenticated']) {
      fail(req(), '42501', owner, role); fail(cancel(), '42501', owner, role)
      fail(`SET request.jwt.claim.role='service_role'; ${req()}`, '42501', owner, role)
    }
    for (const role of ['anon','service_role']) {
      fail(accept(id), '42501', member, role); fail(preview(id), '42501', member, role)
    }
    for (const role of ['anon','authenticated','service_role']) {
      fail('SELECT * FROM site_transfer_private.invitations', '42501', member, role)
      fail(`SELECT transfer_site_ownership('${site}','${owner}','${member}')`, '42501', member, role)
    }
    fail(`SET request.jwt.claim.role='authenticated'; ${req()}`, '42501', owner, 'service_role')
    fail(`SET request.jwt.claim.role='service_role'; ${accept(id)}`, '42501')
    fail(`SET request.jwt.claims='{"role":"authenticated"}'; ${accept(id)}`, '42501')
    fail(`SET request.jwt.claims='{"role":"authenticated","sub":"${member}","is_anonymous":true}'; ${accept(id)}`, '42501')
    expect(pg.call(`BEGIN; SET LOCAL request.jwt.claim.role='authenticated'; SET LOCAL request.jwt.claim.sub='${member}';
      ${accept(id)}; SELECT current_user||':'||auth.role()||':'||auth.uid()||':'||(auth.jwt()->>'role'); COMMIT`, member))
      .toBe(`${site}\nauthenticated:authenticated:${member}:authenticated`)
  })

  it('rejects banned, deleted, anonymous, disabled and ambiguous recipients on the applicable paths', () => {
    const id = invite(); account()
    for (const [set, restore] of [["banned_until=now()+interval '1 hour'", 'banned_until=NULL'], ['deleted_at=now()', 'deleted_at=NULL'],
      ['is_anonymous=true','is_anonymous=false']]) {
      pg.db(`UPDATE auth.users SET ${set} WHERE id='${member}'`)
      fail(accept(id), 'P0002'); fail(req(), '22023', owner, 'service_role')
      pg.db(`UPDATE auth.users SET ${restore} WHERE id='${member}'`)
    }
    pg.db(`INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('${foreign}','${email}',now())`)
    fail(req(), '22023', owner, 'service_role'); fail(accept(id), 'P0002')
    pg.db(`DELETE FROM auth.users WHERE id='${foreign}'`); add(member)
    pg.db(`UPDATE site_members SET manually_disabled=true WHERE user_id='${member}'`)
    fail(accept(id), '22023')
  })

  it('invalidates on replacement, owner-only cancellation, expiry and archive/restore', () => {
    const a = invite(); const b = invite('new@example.test'); account(); fail(accept(a), 'P0002')
    fail(cancel(foreign), '42501', foreign, 'service_role'); expect(service(cancel())).toBe('t'); expect(service(cancel())).toBe('t')
    expect(pg.db('SELECT count(*) FROM site_transfer_private.invitations')).toBe('0'); fail(accept(b), 'P0002')
    pg.db(`UPDATE auth.users SET email_confirmed_at=NULL WHERE id='${member}'`)
    const expired = invite()
    pg.db(`UPDATE site_transfer_private.invitations SET expires_at=now(); UPDATE auth.users SET email_confirmed_at=now() WHERE id='${member}'`)
    fail(accept(expired), 'P0002'); fail(preview(expired), 'P0002')
    const restored = invite(); pg.db(`UPDATE sites SET archived_at=now() WHERE id='${site}'`)
    fail(cancel(), 'P0002', owner, 'service_role'); fail(req(), 'P0002', owner, 'service_role')
    pg.db(`UPDATE sites SET archived_at=NULL WHERE id='${site}'`); fail(accept(restored), 'P0002')
  })

  it('invalidates on any primary owner change, even if returned to the inviting owner', () => {
    const id = invite(); account(); add(foreign)
    pg.db(`INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('${foreign}','other@example.test',now());
      SET request.jwt.claim.role='service_role'; SELECT transfer_site_ownership('${site}','${owner}','${foreign}');
      SELECT transfer_site_ownership('${site}','${foreign}','${owner}')`)
    fail(accept(id), 'P0002'); fail(preview(id), 'P0002')
    fail(req('not-an-email'), '22023', owner, 'service_role'); fail(req(`${owner}@example.test`), '22023', owner, 'service_role')
  })
})