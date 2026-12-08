/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgres, licensePostgresAvailable, licenseUuid as uuid, licenseFixture } from '../security/site-license-postgres'

const pg = licensePostgres()
const [site, owner, worker, colleague, outsider, branch, otherSite, otherBranch] = Array.from({ length: 8 }, (_, i) => uuid(i + 1))
const issue = (display?: string, location = branch, tenant = site) =>
  `SELECT attendance_preview_live_display('${tenant}','${location}',${display ? `'${display}'` : 'NULL'})`
const revoke = () => `SELECT attendance_revoke_live_display('${site}','${branch}')`
const scan = (token: string) => `SELECT attendance_resolve_live_preview('${token}')`
const start = () => JSON.parse(pg.call(issue(), owner)) as { token: string; displayId: string; expiresAt: string }

;(licensePostgresAvailable ? describe : describe.skip)('live display preview (disposable PostgreSQL)', () => {
  beforeAll(() => {
    pg.start(); pg.db(licenseFixture)
    pg.db(`CREATE FUNCTION public.current_user_site_role(uuid) RETURNS text LANGUAGE sql AS $$
      SELECT CASE WHEN $1='${site}' AND auth.uid()='${owner}' THEN 'owner' END $$;
      CREATE FUNCTION public.site_user_has_effective_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION public.current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE TABLE public.site_member_location_restrictions(site_id uuid,site_member_id uuid);
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
      CREATE TABLE public.locations(id uuid PRIMARY KEY,site_id uuid REFERENCES sites,name text,is_active boolean,UNIQUE(site_id,id));
      INSERT INTO sites(id,user_id) VALUES ('${site}','${owner}'),('${otherSite}','${outsider}');
      INSERT INTO locations VALUES ('${branch}','${site}','North',true),('${otherBranch}','${otherSite}','South',true);
      INSERT INTO auth.users(id) VALUES ('${worker}'),('${colleague}'),('${owner}');`)
    for (const file of ['20261205020000_attendance_people','20261205021000_attendance_clock','20261205021100_attendance_live'])
      pg.db(readFileSync(`supabase/migrations/${file}.sql`, 'utf8'))
    for (const user of [worker,colleague]) pg.db(`INSERT INTO attendance_employees(id,site_id,user_id,display_name,employment_active,enrollment_state,location_id)
      VALUES ('${user}','${site}','${user}','Worker',true,'active','${branch}');
      INSERT INTO attendance_employee_locations VALUES ('${site}','${user}','${branch}');`)
  }, 30000)
  beforeEach(() => { pg.db(`UPDATE sites SET archived_at=NULL; UPDATE locations SET is_active=true;
    UPDATE auth.users SET is_anonymous=false; UPDATE attendance_employees SET employment_active=true,enrollment_state='active';
    INSERT INTO attendance_employee_locations VALUES ('${site}','${worker}','${branch}') ON CONFLICT DO NOTHING`) })
  afterAll(() => pg.stop())

  it('enforces branch admin control; neither employee nor anon can read tokens directly', () => {
    expect(() => pg.call(issue(), worker)).toThrow('Not authorized')
    expect(() => pg.call(revoke(), worker)).toThrow('Not authorized')
    expect(() => pg.call(issue(undefined, otherBranch), owner)).toThrow('Branch unavailable')
    expect(() => pg.call(issue(undefined, otherBranch, otherSite), owner)).toThrow('Not authorized')
    for (const role of ['authenticated','anon']) expect(() => pg.call('TABLE attendance_private.live_displays', worker, role)).toThrow(/permission denied/)
    expect(() => pg.call(scan(start().token), worker, 'anon')).toThrow(/permission denied/)
  })

  it('expires, rotates, replaces and revokes per display; old handles cannot revive a revoked display', () => {
    const first = start()
    expect(Date.parse(first.expiresAt) - Date.now()).toBeLessThanOrEqual(30000)
    const next = JSON.parse(pg.call(issue(first.displayId), owner))
    expect(next.displayId).toBe(first.displayId); expect(next.token).not.toBe(first.token)
    expect(() => pg.call(scan(first.token), worker)).toThrow('Preview unavailable')
    pg.db(`UPDATE attendance_private.live_displays SET expires_at=clock_timestamp()-interval '1 second'`)
    expect(() => pg.call(scan(next.token), worker)).toThrow('Preview unavailable')
    const replacement = start()
    expect(() => pg.call(issue(first.displayId), owner)).toThrow('Display unavailable')
    pg.call(revoke(), owner)
    expect(() => pg.call(scan(replacement.token), worker)).toThrow('Preview unavailable')
    expect(() => pg.call(issue(replacement.displayId), owner)).toThrow('Display unavailable')
  })

  it('can be checked independently only by assigned active employees and cannot create a punch or use a static sign', () => {
    const { token } = start()
    for (const user of [worker, colleague, worker]) expect(JSON.parse(pg.call(scan(token),user))).toEqual({ branchName:'North',status:'not_recorded' })
    expect(() => pg.call(scan(token),outsider)).toThrow('Preview unavailable')
    expect(() => pg.call(`SELECT attendance_confirm_punch('${token}',1,'in','${uuid(99)}',0,0,1,clock_timestamp())`,worker)).toThrow()
    const printed = JSON.parse(pg.call(`SELECT attendance_configure_sign('${site}','${branch}',0,0,50,10,'UTC')`,owner))
    expect(() => pg.call(scan(printed.token),worker)).toThrow('Preview unavailable')
    expect(pg.db('SELECT count(*) FROM attendance_punches')).toBe('0')
    pg.db(`UPDATE auth.users SET is_anonymous=true WHERE id='${worker}'`)
    expect(() => pg.call(scan(token),worker)).toThrow('Preview unavailable')
    pg.db(`UPDATE attendance_employees SET employment_active=false,enrollment_state='deactivated' WHERE user_id='${colleague}'`)
    expect(() => pg.call(scan(token),colleague)).toThrow('Preview unavailable')
  })

  it('rejects inactive branches, archived sites and missing assignment even before server expiry', () => {
    const { token } = start()
    pg.db(`UPDATE locations SET is_active=false`)
    expect(() => pg.call(scan(token),worker)).toThrow('Preview unavailable')
    pg.db('UPDATE locations SET is_active=true; UPDATE sites SET archived_at=now()')
    expect(() => pg.call(scan(token),worker)).toThrow('Preview unavailable')
    pg.db(`UPDATE sites SET archived_at=NULL; DELETE FROM attendance_employee_locations WHERE employee_id='${worker}'`)
    expect(() => pg.call(scan(token),worker)).toThrow('Preview unavailable')
  })
})