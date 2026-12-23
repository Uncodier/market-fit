/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licenseActor, licensePostgres, licensePostgresAvailable, licenseUuid as uuid } from '../security/site-license-postgres'

const pg = licensePostgres()
const [site, other, owner, admin, outsider, a, b, c, branch, foreignBranch] = Array.from({ length: 10 }, (_, i) => uuid(i+1))
const call = (sql: string, actor = owner) => pg.call(sql,actor)
const provision = (email: string, at = branch) => `select attendance_provision_employee('${site}','Employee','${email}','${at}')`
const request = (who: string, at = branch) => `select attendance_request_enrollment('${site}','${at}','Applicant ${who}','web')`
const status = (who: string) => JSON.parse(call(`select attendance_my_status('${site}')`,who) || 'null')
const decide = (id: string, state: string) => `select attendance_decide_enrollment('${id}','${state}','${branch}','HR decision')`
const capacity = (n: number) => `select attendance_set_capacity('${site}',${n})`
const summary = () => JSON.parse(call(`select attendance_capacity_summary('${site}')`))
const directory = `attendance_directory('${site}')`
const mailbox = (id: string) => `${id}@example.test`
const manager = (report: string, boss: string, day = 'current_date') => `select attendance_set_manager('${report}','${boss}',${day},'Transfer')`

;(licensePostgresAvailable ? describe : describe.skip)('private attendance people in a socket-only temporary PostgreSQL cluster', () => {
  beforeAll(() => {
    pg.start()
    pg.db(`CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated,anon;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text UNIQUE,email_confirmed_at timestamptz, deleted_at timestamptz,is_anonymous boolean default false,banned_until timestamptz,phone_confirmed_at timestamptz);
      CREATE TABLE sites(id uuid PRIMARY KEY,user_id uuid,archived_at timestamptz);
      CREATE TABLE billing(site_id uuid PRIMARY KEY,plan text);
      CREATE TABLE coverage_test(site_id uuid PRIMARY KEY,paid_through timestamptz NOT NULL);
      CREATE FUNCTION public.effective_site_plan(uuid) RETURNS text LANGUAGE sql STABLE AS $$
        SELECT CASE WHEN EXISTS(SELECT FROM public.coverage_test WHERE site_id=$1 AND paid_through>now()) THEN 'credits' ELSE 'commission' END $$;
      CREATE TABLE locations(site_id uuid,id uuid,is_active boolean default true,UNIQUE(site_id,id));
      CREATE TABLE site_members(site_id uuid,user_id uuid,role text,id uuid default gen_random_uuid());
      CREATE TABLE site_member_location_restrictions(site_id uuid,site_member_id uuid);
      CREATE FUNCTION current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION current_user_site_role(s uuid) RETURNS text LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
        SELECT case when sites.user_id=auth.uid() then 'owner' else (select role from site_members where site_id=s and user_id=auth.uid()) end FROM sites WHERE id=s AND archived_at IS NULL $$;
      CREATE FUNCTION site_user_has_effective_access(s uuid,u uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
        SELECT exists(select from site_members where site_id=s and user_id=u) or exists(select from sites where id=s and user_id=u) $$;
      INSERT INTO sites VALUES('${site}','${owner}'),('${other}','${outsider}'); INSERT INTO billing VALUES('${site}','commission');
      INSERT INTO locations(site_id,id) VALUES('${site}','${branch}'),('${other}','${foreignBranch}');
      INSERT INTO site_members VALUES('${site}','${admin}','admin');
      INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ${[owner,admin,outsider,a,b,c].map(id => `('${id}','${mailbox(id)}',now())`).join(',')};`)
    pg.db(readFileSync('supabase/migrations/20261205020000_attendance_people.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261205025000_hr_roster_preflight.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261205023500_attendance_billing_measurements.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261205030400_attendance_org_directory.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261220005820_credits_plan_attendance.sql','utf8'))
  })
  afterAll(pg.stop)
  beforeEach(() => pg.db(`TRUNCATE attendance_employees,attendance_employee_locations,attendance_enrollment_events,attendance_private.invites,
    attendance_private.reporting_lines,attendance_private.capacity,attendance_private.domain_proofs,attendance_private.domain_rules CASCADE;
    UPDATE auth.users SET email_confirmed_at=now(); UPDATE billing SET plan='commission'`))

  it('includes ten attendance employees while the monthly email license is paid', () => {
    pg.db(`UPDATE billing SET plan='credits'; INSERT INTO coverage_test VALUES('${site}',now()+interval '1 day')`)
    expect(summary().included).toBe(10)
    pg.db(`UPDATE coverage_test SET paid_through=now()-interval '1 second'`)
    expect(summary().included).toBe(0)
  })

  it('filters directory employees before paging, independently of attendance enrollment or the manager picker', () => {
    pg.db(`INSERT INTO attendance_employees(site_id,display_name,department,employment_active,enrollment_state,pending_reason) VALUES
      ('${site}','A','Retail Ops',true,'pending','unclaimed'),('${site}','B','Ops',true,'deactivated',null),
      ('${site}','C','Ops',true,'pending','unclaimed'),('${site}','D','Archives',false,'deactivated',null),
      ('${site}','E','Hidden',false,'pending','review'),('${site}','F','Hidden',false,'rejected',null),
      ('${other}','G','Other site',true,'pending','unclaimed')`)
    const names = (status:string, department='NULL', search='', offset=0, limit=20) =>
      `select display_name from attendance_org_directory('${site}','${search}',${department},'${status}',${offset},${limit})`
    expect(call(names('active',"'Ops'",'oPs',1,1))).toBe('C')
    expect(call(names('active',"'Ops'",'%'))).toBe('')
    expect(call(names('terminated'))).toBe('D')
    expect(call(names('all'))).toBe('A\nB\nC\nD')
    expect(call(`select display_name from ${directory}`)).toBe('A\nB\nC')
    const departments = `select attendance_org_departments('${site}')`
    expect(call(departments)).toBe('{Archives,Ops,"Retail Ops"}')
    for (const sql of [departments,names('all')]) expect(()=>call(sql,outsider)).toThrow('Not authorized')
    expect(()=>call(names('pending'))).toThrow('Invalid directory filter')
  })

  it('preflights without writing and skips conflicts, applicants, missing identities and concurrent replays',async()=>{
    const csv=(name:string,email:string|null)=>({name,email,branch})
    const rows=[csv('Fresh','new@example.test'),csv('No email',null),csv('Applicant',mailbox(a)),csv('Employee',mailbox(b)),csv('Other name',mailbox(b)),csv('Employee','unmatched@example.test')]
    call(request(a),a);call(provision(mailbox(b)))
    const roster=(batch:typeof rows,confirm:boolean)=>`select attendance_hr_roster('${site}','${JSON.stringify(batch)}'::jsonb,${confirm})`
    expect(()=>call(roster(rows,false),outsider)).toThrow()
    expect(JSON.parse(call(roster(rows,false)))).toEqual(['new','missing_email','pending','conflict','conflict','conflict'])
    expect(pg.db('select count(*) from attendance_employees')).toBe('2')
    expect(JSON.parse(call(roster([rows[3]],false)))).toEqual(['existing'])
    expect(JSON.parse(call(roster([rows[4]],false)))).toEqual(['conflict'])
    const responses=await Promise.all([1,2].map(()=>pg.concurrent(licenseActor(roster(rows,true),owner))))
    expect(responses.map(r=>JSON.parse(r)[0]).sort()).toEqual(['created','existing'])
    expect(pg.db('select count(*) from attendance_employees')).toBe('3')
    expect(pg.db("select auto_enroll from attendance_private.invites where email='new@example.test'")).toBe('f')
    expect(status(a).employmentActive).toBe(false)
    const stale=[csv('Fresh arrival',mailbox(c))]; expect(JSON.parse(call(roster(stale,false)))).toEqual(['new'])
    call(request(c),c);expect(JSON.parse(call(roster(stale,true)))).toEqual(['pending']);expect(status(c).employmentActive).toBe(false)
  })
  it('queues private requests without identity/seat escalation; rejection and termination survive rescans', () => {
    const id = call(request(a),a)
    expect(call(request(a),a)).toBe(id)
    expect(status(a)).toMatchObject({ employmentActive:false,enrollmentState:'pending',pendingReason:'review',requestedLocationId:branch,locationId:null })
    expect(status(b)).toBeNull()
    expect(call(`select count(*) from ${directory}`)).toBe('0')
    expect(call('select count(*) from attendance_employees',a)).toBe('0')
    expect(call('select count(*) from attendance_enrollment_events',b)).toBe('0')
    expect(call('select count(*) from attendance_enrollment_events',a)).toBe('1')
    for (const sql of [decide(id,'active'), provision(mailbox(b)),capacity(2),`select * from ${directory}`]) expect(() => call(sql,a)).toThrow('Not authorized')
    expect(() => pg.call(request(a),a,'anon')).toThrow('permission denied')
    expect(() => call(`UPDATE attendance_employees SET employment_active=true`)).toThrow('permission denied')
    expect(() => call('select * from attendance_private.invites')).toThrow('permission denied')
    expect(() => call(request(a,foreignBranch),a)).toThrow('Branch unavailable')
    call(decide(id,'verify')); expect(status(a).pendingReason).toBe('verification')
    call(decide(id,'rejected')); call(request(a),a); expect(status(a).enrollmentState).toBe('rejected')
    call(capacity(1)); call(decide(id,'active')); call(decide(id,'terminated')); call(request(a),a)
    expect(status(a)).toMatchObject({employmentActive:false,enrollmentState:'deactivated'})
    expect(pg.db('select count(*) from site_members')).toBe('1')
  })

  it('uses included slots automatically and restricts excess claims until extra capacity is available', () => {
    pg.db("UPDATE billing SET plan='engine'")
    call(provision(mailbox(a))); call(request(a), a)
    expect(status(a).enrollmentState).toBe('active')
    expect(summary()).toMatchObject({ included: 10, active: 1, authorizedAdditional: 0 })
    pg.db("UPDATE billing SET plan='commission'")
    call(provision(mailbox(b))); call(request(b), b)
    call(request(c), c)
    expect(status(b).pendingReason).toBe('capacity')
    expect(status(c).pendingReason).toBe('review')
    const waiting = `select count(*) from attendance_employees where site_id='${site}' and enrollment_state='pending' and pending_reason='capacity'`
    expect(call(waiting)).toBe('1')
    expect(call(waiting, outsider)).toBe('0')
    call(capacity(2)); call(request(b), b)
    expect(status(b).enrollmentState).toBe('active')
    expect(call(waiting)).toBe('0')
    expect(status(c).pendingReason).toBe('review')
  })

  it('freezes only the measured excess for reconciliation, never the authorized maximum',()=>{
    call(capacity(3)); const id=call(request(a),a);call(decide(id,'active'))
    const measure=`select attendance_measure_billing('${site}','${uuid(45)}')`
    expect(()=>call(measure,admin)).toThrow('Billing owner required')
    const first=JSON.parse(call(measure));expect(first).toMatchObject({included:0,active:1,additional:1,authorizedAdditional:3})
    call(decide(id,'deactivated'));expect(JSON.parse(call(measure))).toEqual(first)
    expect(JSON.parse(call(`select attendance_measure_billing('${site}','${uuid(46)}')`)).additional).toBe(0)
  })

  it('one verified employee across overlapping provision/claim; serializes capacity and exempts active workspace seats', async () => {
    call(capacity(1)); expect(() => call(capacity(2),admin)).toThrow('Billing owner')
    const ids = await Promise.all([pg.concurrent(licenseActor(provision(mailbox(a)),owner)),pg.concurrent(licenseActor(request(a),a))])
    expect(ids[0]).toBe(ids[1]); expect(status(a).enrollmentState).toBe('active')
    call(decide(ids[0],'deactivated'))
    for (const user of [b,c,admin]) call(provision(mailbox(user)))
    await Promise.all([b,c].map(user => pg.concurrent(licenseActor(request(user),user))))
    expect([status(b).pendingReason,status(c).pendingReason].filter(Boolean)).toEqual(['capacity'])
    expect(summary()).toEqual({included:0,active:1,additional:1,authorizedAdditional:1})
    call(request(admin),admin); expect(status(admin).enrollmentState).toBe('active'); expect(summary().active).toBe(1)
    pg.db("UPDATE billing SET plan='foundry'"); expect(summary().included).toBe(50); expect(summary().additional).toBe(0)
    expect(pg.db('select count(*) from site_members')).toBe('1')
  })

  it('enforces corporate domain proof, explicit branch opt-in and verified mailbox independently', () => {
    const rule = `select attendance_set_domain_rule('${site}','example.test','${branch}',true)`
    expect(() => call(rule)).toThrow('proof required')
    pg.db(`INSERT INTO attendance_private.domain_proofs VALUES('example.test','${site}','pilot operator','DNS and corporate review',now()+interval '7 days'); UPDATE billing SET plan='engine'`)
    call(request(a),a); expect(status(a).pendingReason).toBe('review')
    call(rule); pg.db(`UPDATE auth.users SET email_confirmed_at=null,phone_confirmed_at=now() WHERE id='${b}'`)
    call(request(b),b); expect(status(b).pendingReason).toBe('review')
    call(request(c),c); expect(status(c).enrollmentState).toBe('active')
    expect(() => call(`delete from attendance_private.domain_proofs`)).toThrow('permission denied')
  })

  it('denies archived tenants and legacy branch-restricted admins even if role helper returns admin', () => {
    pg.db(`insert into site_member_location_restrictions select site_id,id from site_members where user_id='${admin}'`)
    expect(() => call(provision(mailbox(b)),admin)).toThrow('Not authorized')
    pg.db('truncate site_member_location_restrictions'); pg.db(`update sites set archived_at=now() where id='${site}'`)
    try { expect(() => call(provision(mailbox(b)))).toThrow('Not authorized') } finally { pg.db('update sites set archived_at=null') }
  })

  it('does not admit a queued corporate applicant after proof expires even if capacity becomes available', () => {
    pg.db(`INSERT INTO attendance_private.domain_proofs VALUES('example.test','${site}','operator','verified',now()+interval '1 day')`)
    call(`select attendance_set_domain_rule('${site}','example.test','${branch}',true)`)
    call(request(a),a); expect(status(a)).toMatchObject({pendingReason:'capacity',employmentActive:false})
    call(request(a),a); expect(call('select count(*) from attendance_enrollment_events')).toBe('2')
    pg.db(`update attendance_private.domain_proofs set valid_until=now()-interval '1 day'`)
    call(capacity(1)); call(request(a),a)
    expect(status(a)).toMatchObject({pendingReason:'review',enrollmentState:'pending'})
    expect(summary().active).toBe(0)
  })

  it('late mailbox confirmation claims only the employer profile; HR-only provisioning does not autoactivate', () => {
    pg.db("UPDATE billing SET plan='engine'")
    const id=call(provision(mailbox(a))); pg.db(`UPDATE auth.users SET email_confirmed_at=NULL WHERE id='${a}'`)
    expect(call(request(a),a)).not.toBe(id)
    pg.db(`UPDATE auth.users SET email_confirmed_at=now() WHERE id='${a}'`)
    expect(call(request(a),a)).toBe(id); expect(status(a).enrollmentState).toBe('active')
    expect(call('select count(*) from attendance_employees')).toBe('1')
    const hr=call(`select attendance_provision_employee('${site}','HR only','${mailbox(b)}','${branch}',false)`)
    expect(call(request(b),b)).toBe(hr); expect(status(b).enrollmentState).toBe('pending')
    expect(summary().active).toBe(1)
  })

  it('rejects cycles across future changes and concurrent edits; departed managers leave visible reassignment flags', async () => {
    const [x,y,z] = [a,b,c].map(id => call(provision(mailbox(id))))
    expect(() => call(manager(x,x))).toThrow(); expect(() => call(manager(x,other))).toThrow('Invalid reporting')
    call(manager(x,y,'current_date+15')); expect(() => call(manager(y,x))).toThrow('Reporting cycle')
    const results = await Promise.allSettled([manager(y,z),manager(z,y)].map(sql => pg.concurrent(licenseActor(sql,owner))))
    expect(results.map(r=>r.status).sort()).toEqual(['fulfilled','rejected'])
    const boss = results[0].status==='fulfilled'?z:y, report = boss===z?y:z
    expect(call(`select manager_id from ${directory} where id='${report}'`)).toBe(boss)
    const chart = `attendance_org_directory('${site}','',NULL,'all',0,20)`
    expect(call(`select manager_id from ${chart} where id='${report}'`)).toBe(boss)
    expect(call(`select manager_id is null from ${chart} where id='${x}'`)).toBe('t')
    call(decide(boss,'terminated'))
    expect(call(`select manager_id is null and needs_reassignment from ${chart} where id='${report}'`)).toBe('t')
    expect(call(`select needs_reassignment from ${directory} where id='${report}'`)).toBe('t')
    expect(call(`select count(*) from ${directory} where id='${boss}'`)).toBe('0')
  })
})
