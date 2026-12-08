/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgres, licensePostgresAvailable, licenseUuid as uuid, licenseFixture } from '../security/site-license-postgres'

const pg = licensePostgres()
const [site, other, owner, worker, employee, branch, foreign] = Array.from({ length: 7 }, (_, i) => uuid(i + 1))
const rpc = (action = 'in', time = '2024-11-06 09:00Z', request = uuid(10), location = branch) =>
  `SELECT attendance_create_manual_punch('${site}','${employee}','${location}','${action}','${time}',' Missed scan ','${request}')`

;(licensePostgresAvailable ? describe : describe.skip)('manual attendance in isolated PostgreSQL', () => {
  beforeAll(() => {
    pg.start()
    pg.db(licenseFixture)
    pg.db(`CREATE FUNCTION public.current_user_site_role(uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN $1='${site}' AND auth.uid()='${owner}' THEN 'owner' WHEN $1='${site}' AND auth.uid()='${uuid(9)}' THEN 'admin' END $$;
      CREATE FUNCTION public.site_user_has_effective_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION public.current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE TABLE site_member_location_restrictions(site_id uuid,site_member_id uuid);
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
      CREATE TABLE locations(id uuid PRIMARY KEY,site_id uuid REFERENCES sites,name text,is_active boolean,UNIQUE(site_id,id));
      INSERT INTO sites(id,user_id) VALUES('${site}','${owner}'),('${other}','${worker}');
      INSERT INTO locations VALUES('${branch}','${site}','North',true),('${foreign}','${other}','Foreign',true);
      INSERT INTO auth.users(id) VALUES('${worker}'),('${owner}');`)
    for (const migration of ['20261205020000_attendance_people', '20261205021000_attendance_clock', '20261205021100_attendance_live',
      '20261205021200_attendance_policy', '20261205021400_attendance_open_shifts', '20261205021500_attendance_timesheets',
      '20261205021600_attendance_policy_timesheets', '20261205022000_attendance_payroll']) pg.db(readFileSync(`supabase/migrations/${migration}.sql`, 'utf8'))
    for (const migration of ['20261205030100_attendance_closed_time', '20261205030200_attendance_correction_queue',
      '20261207010100_attendance_manual_punch', '20261207010200_attendance_admin_correction']) {
      pg.db(readFileSync(`supabase/migrations/${migration}.sql`, 'utf8'))
    }
    pg.db(`INSERT INTO attendance_employees(id,site_id,user_id,display_name,employment_active,enrollment_state,location_id)
      VALUES('${employee}','${site}','${worker}','Staff',true,'active','${branch}');`)
  }, 30000)
  afterAll(pg.stop)
  beforeEach(() => pg.db(`TRUNCATE attendance_private.pay_runs,attendance_private.pending_adjustments,
    attendance_private.pay_slips,attendance_private.pay_remittances,
    attendance_timesheet_intervals,attendance_timesheet_approvals,attendance_punches,attendance_corrections;
    UPDATE attendance_employees SET user_id='${worker}';`))

  it('audits a manual punch and reuses the same receipt on retry', () => {
    const id = pg.call(rpc(), owner)
    expect(pg.call(rpc(), owner)).toBe(id)
    expect(pg.db(`SELECT recorded_by,manual_reason,manual_created_at IS NOT NULL FROM attendance_punches WHERE id='${id}'`)).toBe(`${owner}|Missed scan|t`)
    const punches = JSON.parse(pg.call(`SELECT attendance_list_punches('${site}',NULL,'2024-11-06','2024-11-07')`, owner))
    expect(punches).toEqual([expect.objectContaining({ id, channel: 'manual', presenceResult: 'not_collected', version: null, timeZone: 'UTC' })])
    const shifts = `SELECT employee_id FROM attendance_open_shifts('${site}')`
    expect(pg.call(shifts, owner)).toBe(employee)
    expect(() => pg.call(rpc('out', '2024-11-06 17:00Z'), owner)).toThrow('Request conflicts')
    pg.call(rpc('out', '2024-11-06 17:00Z', uuid(11)), owner)
    expect(pg.call(shifts, owner)).toBe('')
    expect(pg.db(`SELECT minutes FROM attendance_private.time_rows('${site}','${employee}') WHERE issue IS NULL`)).toBe('480')
  })

  it('rejects unauthorized actors, invalid chronology, and closed payroll', () => {
    expect(() => pg.call(rpc(), worker)).toThrow('Not authorized')
    expect(() => pg.call(rpc(), owner, 'anon')).toThrow('permission denied')
    expect(() => pg.call(rpc('in', undefined, undefined, foreign), owner)).toThrow('Branch unavailable')
    expect(() => pg.call(rpc('in', 'infinity'), owner)).toThrow('Invalid manual attendance')
    expect(() => pg.call(rpc('out'), owner)).toThrow('Conflicting attendance evidence')
    pg.db(`UPDATE attendance_employees SET user_id='${owner}'`)
    expect(() => pg.call(rpc(), owner)).toThrow()
    pg.db(`UPDATE attendance_employees SET user_id='${worker}';
      INSERT INTO attendance_private.pay_calendars VALUES('${site}','Acme','USD','UTC',1,0,'${owner}') ON CONFLICT DO NOTHING;
      INSERT INTO attendance_private.pay_runs(id,site_id,period_start,currency,state,revision,snapshot)
      VALUES('${uuid(20)}','${site}','2024-11-04','USD','closed','test','{"zone":"UTC"}');`)
    expect(() => pg.call(rpc(), owner)).toThrow('Payroll week is closed')
    expect(pg.db('SELECT count(*) FROM attendance_punches')).toBe('0')
  })

  it('keeps an approved day immutable', () => {
    pg.call(rpc(), owner)
    pg.call(rpc('out', '2024-11-06 17:00Z', uuid(11)), owner)
    const scope = `'${site}','${employee}','${branch}','2024-11-06'`
    const { revision } = JSON.parse(pg.call(`SELECT attendance_timesheet_review(${scope})`, owner))
    pg.call(`SELECT attendance_timesheet_approve(${scope},'${revision}')`, owner)
    expect(() => pg.call(rpc('in', '2024-11-06 18:00Z', uuid(12)), owner)).toThrow('immutable approved time')
    expect(pg.db('SELECT count(*) FROM attendance_punches')).toBe('2')
  })

  it('queues a correction for another admin, without changing the original punch', () => {
    const reviewer = uuid(9)
    const punchId = pg.call(rpc(), owner)
    const shift = `SELECT punch_id FROM attendance_open_shifts('${site}')`
    expect(pg.call(shift, owner)).toBe(punchId)
    const request = `SELECT attendance_request_admin_correction('${site}','${punchId}','2024-11-06 09:30Z',' Wrong time ','${uuid(21)}')`
    expect(() => pg.call(request, worker)).toThrow('Not authorized')
    expect(() => pg.call(request.replace(site, other), owner)).toThrow('Not authorized')
    const row = JSON.parse(pg.call(request, owner))
    expect(row).toMatchObject({ punchId, employeeId: employee, locationId: branch, action: 'in', status: 'pending', reason: 'Wrong time' })
    expect(JSON.parse(pg.call(request, owner)).id).toBe(row.id)
    expect(() => pg.call(request.replace(uuid(21), uuid(22)), owner)).toThrow('attendance_correct_once')
    const queue = `SELECT attendance_correction_queue('${site}',NULL,'pending',NULL,NULL)`
    expect(JSON.parse(pg.call(queue, owner))[0]).toMatchObject({ id: row.id, canReview: false })
    expect(JSON.parse(pg.call(queue, reviewer))[0]).toMatchObject({ id: row.id, canReview: true })
    const review = `SELECT attendance_review_correction('${site}','${row.id}','approved','Verified')`
    expect(() => pg.call(review, owner)).toThrow()
    expect(JSON.parse(pg.call(review, reviewer)).status).toBe('approved')
    expect(pg.call(shift, reviewer)).toBe('')
    expect(pg.db(`SELECT recorded_at='2024-11-06 09:00Z'::timestamptz FROM attendance_punches WHERE id='${punchId}'`)).toBe('t')
  })
})