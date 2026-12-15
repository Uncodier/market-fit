/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgres, licensePostgresAvailable, licenseActor, licenseUuid as uuid, licenseFixture } from '../security/site-license-postgres'

const pg = licensePostgres()
const [site, otherSite, owner, worker, stranger, employee, branch, otherBranch, request, admin] = Array.from({ length: 10 }, (_, i) => uuid(i + 1))
const configure = (loc = branch, tenant = site) => `SELECT attendance_configure_sign('${tenant}','${loc}',10,-20,100,25,'America/Chicago')`
const call = (sql: string, actor = worker) => pg.call(sql, actor)
let token: string
const scan = () => `SELECT attendance_resolve_scan('${token}')`
const punch = (action = 'in', key = request, factors = "10,-20,5,clock_timestamp()") =>
  `SELECT attendance_confirm_punch('${token}',1,'${action}','${key}',${factors})`
const corrections = (scope: string) => `SELECT attendance_list_corrections('${site}','${scope}')`
const requestFix = (punchId = 'NULL', act = 'out') => `SELECT attendance_request_correction('${site}','${branch}',${punchId},'${act}',now()-interval '1 second','Forgot to punch','${request}')`
const review = (id: string, decision = 'approved') => `SELECT attendance_review_correction('${site}','${id}','${decision}','Checked with supervisor')`

;(licensePostgresAvailable ? describe : describe.skip)('attendance clock in isolated PostgreSQL', () => {
  beforeAll(() => {
    pg.start()
    pg.db(licenseFixture)
    pg.db(`CREATE FUNCTION public.current_user_site_role(uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE
      WHEN $1='${site}' AND auth.uid()='${owner}' THEN 'owner' WHEN $1='${site}' AND auth.uid()='${admin}' THEN 'admin' END $$;
      CREATE FUNCTION public.site_user_has_effective_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION public.current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE TABLE public.site_member_location_restrictions(site_id uuid,site_member_id uuid);
      CREATE TABLE auth.users (id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
      CREATE TABLE public.locations(id uuid PRIMARY KEY,site_id uuid REFERENCES sites,name text,is_active boolean,UNIQUE(site_id,id));
      INSERT INTO sites(id,user_id) VALUES ('${site}','${owner}'),('${otherSite}','${stranger}');
      INSERT INTO locations VALUES ('${branch}','${site}','North',true),('${otherBranch}','${otherSite}','South',true);
      INSERT INTO auth.users(id) VALUES ('${worker}'),('${admin}');`)
    for (const file of ['20261205020000_attendance_people','20261205021000_attendance_clock','20261205021200_attendance_policy','20261205021400_attendance_open_shifts','20261205030200_attendance_correction_queue'])
      pg.db(readFileSync(`supabase/migrations/${file}.sql`, 'utf8'))
    pg.db(`INSERT INTO attendance_employees(id,site_id,user_id,display_name,employment_active,enrollment_state,location_id)
      VALUES ('${employee}','${site}','${worker}','Employee',true,'active','${branch}')`)
  }, 30000)
  afterAll(() => pg.stop())
  beforeEach(() => {
    pg.db(`TRUNCATE attendance_punches,attendance_sign_policies,attendance_corrections;
      UPDATE sites SET archived_at=NULL;
      UPDATE locations SET is_active=true;
      UPDATE attendance_employees SET user_id='${worker}', employment_active=true,enrollment_state='active',pending_reason=NULL;
      INSERT INTO attendance_employee_locations VALUES ('${site}','${employee}','${branch}') ON CONFLICT DO NOTHING;`)
    token = JSON.parse(call(configure(), owner)).token
  })

  it('binds sign configuration and resolution to active branches; rotation and revocation invalidate the previous code', () => {
    const getConfig = `SELECT attendance_get_sign('${site}','${branch}')`
    expect(() => call(getConfig)).toThrow('Access denied')
    expect(JSON.parse(call(getConfig,owner))).toMatchObject({enabled:true,token,version:1,radiusMeters:100})
    expect(() => call(configure())).toThrow('Not authorized')
    expect(() => call(configure(otherBranch), owner)).toThrow()
    expect(() => call(configure(otherBranch, otherSite), owner)).toThrow()
    expect(() => call(configure().replace('America/Chicago', 'Bad/Timezone'), owner)).toThrow()
    expect(JSON.parse(call(scan(), stranger))).toMatchObject({ eligible: false, nextAction: null, branchName: 'North' })
    expect(JSON.parse(call(scan()))).toMatchObject({ eligible: true, nextAction: 'in', version: 1 })
    const rotated = JSON.parse(call(configure(), owner))
    expect(rotated.version).toBe(2); expect(() => call(scan())).toThrow(); expect(() => call(punch())).toThrow()
    token = rotated.token
    call(`SELECT attendance_revoke_sign('${site}','${branch}')`, owner)
    expect(JSON.parse(call(getConfig,owner))).toEqual({enabled:false})
    expect(() => call(scan())).toThrow()
  })

  it('shows only the effective open shift and never exposes the roster to clock-only employees',()=>{
    const open=`SELECT display_name FROM attendance_open_shifts('${site}','${branch}')`
    expect(()=>call(open)).toThrow('unavailable')
    expect(call(open,owner)).toBe('')
    call(punch());expect(call(open,owner)).toBe('Employee')
    call(punch('out',uuid(35)));expect(call(open,owner)).toBe('')
  })

  it('denies stale, missing, future, inaccurate, out-of-radius, and non-finite evidence and unauthorized callers', () => {
    for (const factors of ["10,-20,3,now()-interval '61 seconds'", "10,-20,3,now()+interval '5 seconds'", 'NULL,-20,5,now()',
      '10,-20,NULL,now()', '10,-20,26,now()', '10,-20,0,now()', "'NaN',-20,1,now()", "10,-20,'Infinity',now()", '10.001,-20,3,now()',
      '10.0008,-20,22,now()', '10,-20,3,NULL']) expect(() => call(punch('in', request, factors))).toThrow()
    expect(() => call(punch('live'))).toThrow()
    expect(() => call(punch(), stranger)).toThrow()
    expect(() => pg.call(scan(), worker, 'anon')).toThrow('permission denied')
    pg.db(`DELETE FROM attendance_employee_locations`); expect(() => call(punch())).toThrow('Branch unavailable')
    pg.db(`INSERT INTO attendance_employee_locations VALUES ('${site}','${employee}','${branch}'); UPDATE attendance_employees SET enrollment_state='deactivated',employment_active=false`)
    expect(() => call(punch())).toThrow()
    pg.db(`UPDATE attendance_employees SET enrollment_state='active',employment_active=true; UPDATE locations SET is_active=false`)
    expect(() => call(punch())).toThrow(); pg.db(`UPDATE locations SET is_active=true; UPDATE sites SET archived_at=now()`)
    expect(() => call(punch())).toThrow()
    expect(pg.db('SELECT count(*) FROM attendance_punches')).toBe('0')
  })

  it('serializes requests per employee, returns the same receipt on retry, and exposes only scoped history', async () => {
    const both = await Promise.all([1,2].map(() => pg.concurrent(licenseActor(punch(),worker))))
    expect(both[0]).toEqual(both[1]); const receipt = JSON.parse(both[0])
    expect(() => call(punch('out'))).toThrow('conflicts')
    expect(() => call(punch('in', uuid(20)))).toThrow('Shift changed')
    expect(JSON.parse(call(scan())).nextAction).toBe('out')
    const checkout = JSON.parse(call(punch('out', uuid(20))))
    expect(checkout).toMatchObject({ action: 'out', status: 'confirmed', timeZone: 'America/Chicago' })
    const history = `SELECT attendance_my_receipts('${site}')`
    expect(JSON.parse(call(history))).toEqual([checkout,receipt]); expect(JSON.parse(call(history,stranger))).toEqual([])
    const list = `SELECT attendance_list_punches('${site}','${branch}',now()-interval '1 day',now())`
    expect(JSON.parse(call(list,owner))).toHaveLength(2); expect(() => call(list)).toThrow('Access denied')
    expect(() => call(list.replace('1 day','32 days'),owner)).toThrow('Invalid date range')
    for (const table of ['attendance_punches', 'attendance_sign_policies','attendance_corrections']) {
      expect(() => call(`SELECT * FROM ${table}`)).toThrow('permission denied')
      expect(() => call(`DELETE FROM ${table}`, owner)).toThrow('permission denied')
    }
  })

  it('keeps corrections private, disallows self review, and does not overwrite a punch when approving an adjustment', () => {
    const p = JSON.parse(call(punch()))
    const sql = requestFix(`'${p.id}'`,'in').replace("now()-interval '1 second'", "'2026-01-01T12:00:00Z'")
    expect(() => call(sql,stranger)).toThrow(); const fix=JSON.parse(call(sql))
    expect(JSON.parse(call(sql))).toEqual(fix); expect(fix.originalAt).toBe(p.recordedAt)
    expect(JSON.parse(call(corrections('personal'), stranger))).toEqual([])
    expect(() => call(corrections('admin'))).toThrow(); expect(JSON.parse(call(corrections('admin'), owner))).toEqual([fix])
    expect(() => call(review(fix.id))).toThrow('Not authorized')
    pg.db(`UPDATE attendance_employees SET user_id='${admin}'`)
    expect(() => call(review(fix.id),admin)).toThrow()
    const decision=JSON.parse(call(review(fix.id),owner)); expect(decision.status).toBe('approved')
    expect(JSON.parse(call(review(fix.id),owner))).toEqual(decision)
    expect(() => call(review(fix.id,'rejected'),owner)).toThrow('Already reviewed')
    expect(pg.db(`SELECT recorded_at='${p.recordedAt}' FROM attendance_punches WHERE id='${p.id}'`)).toBe('t')
  })

  it('scopes identified review evidence before the page limit and preserves tied timestamp cursors', () => {
    const east = uuid(81)
    const at = '2026-04-02T01:02:03.123456Z'
    pg.db(`INSERT INTO locations VALUES ('${east}','${site}','East',true);
      UPDATE attendance_employees SET employee_number='107';
      INSERT INTO attendance_corrections(site_id,employee_id,location_id,request_id,requested_by,requested_at,action,proposed_at,reason,status)
      SELECT '${site}','${employee}',CASE WHEN n<=230 THEN '${east}'::uuid ELSE '${branch}'::uuid END,
        gen_random_uuid(),'${worker}',CASE WHEN n<=240 THEN now() ELSE '${at}'::timestamptz END,
        'out',now(),'Missing checkout',CASE WHEN n BETWEEN 231 AND 240 THEN 'rejected' ELSE 'pending' END
      FROM generate_series(1,272) AS g(n)`)
    const query = (timestamp = 'NULL', id = 'NULL', status = "'pending'", location = branch) =>
      `SELECT attendance_correction_queue('${site}','${location}',${status},${timestamp},${id})`
    const first = JSON.parse(call(query(),owner))
    expect(first).toHaveLength(26)
    expect(first[0]).toMatchObject({displayName:'Employee',employeeNumber:'107',branchName:'North',canReview:true,originalAt:null,status:'pending'})
    const last = first[24]
    const second = JSON.parse(call(query(`'${last.requestedAt}'`,`'${last.id}'`),owner))
    expect(second).toHaveLength(7); expect(second[0].id).toBe(first[25].id)
    const ids = [...first.slice(0,25),...second].map(row=>row.id)
    expect(ids).toEqual([...new Set(ids)].sort().reverse())
    expect(JSON.parse(call(query('NULL','NULL',"'rejected'"),owner))).toHaveLength(10)
    expect(JSON.parse(call(query('NULL','NULL',"'pending'",otherBranch),owner))).toEqual([])
    expect(() => call(query())).toThrow('Access denied')
    expect(() => call(query().replace(site,otherSite),owner)).toThrow('Access denied')
    expect(() => call(query('NULL',`'${last.id}'`),owner)).toThrow('Invalid queue filter')
    expect(() => call(query('NULL','NULL',"'invalid'"),owner)).toThrow('Invalid queue filter')
    expect(() => pg.call(query(),owner,'anon')).toThrow('permission denied')
    pg.db(`UPDATE attendance_employees SET user_id='${admin}'`)
    expect(JSON.parse(call(query(),admin))[0].canReview).toBe(false)
    pg.db(`INSERT INTO site_members(id,site_id,user_id,role) VALUES ('${uuid(83)}','${site}','${admin}','admin');
      INSERT INTO site_member_location_restrictions VALUES ('${site}','${uuid(83)}')`)
    expect(() => call(query(),admin)).toThrow('Access denied')
    expect(JSON.parse(call(corrections('personal'),worker))).toEqual([])
  })

  it('preserves overnight shifts and requires explicit same-branch checkout until a missing checkout is independently approved', () => {
    const second = uuid(23)
    pg.db(`INSERT INTO locations VALUES ('${second}','${site}','East',true); INSERT INTO attendance_employee_locations VALUES ('${site}','${employee}','${second}')`)
    const secondToken=JSON.parse(call(configure(second),owner)).token
    call(punch())
    // Simulate an open shift spanning yesterday; the API never supplies recorded_at.
    pg.db(`UPDATE attendance_punches SET recorded_at=now()-interval '1 day'`)
    expect(JSON.parse(call(scan())).nextAction).toBe('out')
    expect(JSON.parse(call(scan().replace(token,secondToken))).nextAction).toBeNull()
    expect(() => call(punch('out',uuid(24)).replace(token,secondToken))).toThrow('wrong checkout branch')
    const correction=JSON.parse(call(requestFix()))
    expect(correction.status).toBe('pending'); expect(JSON.parse(call(scan())).nextAction).toBe('out')
    call(review(correction.id),owner)
    expect(JSON.parse(call(scan())).nextAction).toBe('in')
    expect(pg.db('SELECT count(*) FROM attendance_punches')).toBe('1')
  })
})