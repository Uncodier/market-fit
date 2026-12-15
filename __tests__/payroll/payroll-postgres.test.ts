/** @jest-environment node */
import { closedTimeCases } from './closed-time-cases'
import { readFileSync } from 'fs'
import { licensePostgres,licensePostgresAvailable,licenseUuid as uid,licenseFixture,licenseActor } from '../security/site-license-postgres'
const pg=licensePostgres(), [site,other,owner,worker,e,branch,east,admin]=Array.from({length:8},(_,i)=>uid(i+1))
const start='2024-01-01'
const assign=(basis='hourly',rate=20,from=start,to='2024-01-07')=>`select payroll_assign('${site}','${e}','${from}','${to}','${basis}',${rate},1.5,NULL,2400,NULL,120,10,5,'Published terms','Permanent')`
const review=(rev?:string)=>`select payroll_review_period('${site}','${start}','2024-01-07'${rev?`, '${rev}'`:''})`
const read=(rev?:string)=>JSON.parse(pg.call(review(rev),owner))
function work(day:number,hours:number,at=8,loc=branch) {
  const date=`2024-01-0${day}`,time=`${date} ${String(at).padStart(2,'0')}:00Z`
  pg.db(`WITH a AS (INSERT INTO attendance_timesheet_approvals(site_id,employee_id,location_id,work_date,approved_by,revision)
    VALUES('${site}','${e}','${loc}','${date}','${owner}','revision') RETURNING id)
    INSERT INTO attendance_timesheet_intervals(approval_id,start_source_id,end_source_id,start_at,end_at,time_zone,minutes,classification)
    SELECT id,gen_random_uuid(),gen_random_uuid(),'${time}','${time}'::timestamptz+interval '${hours} hours','UTC',${hours*60},'worked' FROM a`)
}
;(licensePostgresAvailable?describe:describe.skip)('internal payroll on isolated PostgreSQL',()=>{
  beforeAll(()=>{pg.start();pg.db(licenseFixture);pg.db(`CREATE FUNCTION public.current_user_site_role(uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN $1='${site}' AND auth.uid()='${owner}' THEN 'owner' WHEN auth.uid()='${admin}' THEN 'admin' END $$;
    CREATE FUNCTION public.site_user_has_effective_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE TABLE site_member_location_restrictions(site_id uuid,site_member_id uuid);
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
    CREATE TABLE locations(id uuid PRIMARY KEY,site_id uuid REFERENCES sites,name text,is_active boolean,UNIQUE(site_id,id));
    INSERT INTO sites(id,user_id) VALUES('${site}','${owner}'),('${other}','${admin}');
    INSERT INTO locations VALUES('${branch}','${site}','North',true),('${east}','${site}','East',true);
    INSERT INTO auth.users(id) VALUES('${worker}'),('${owner}'),('${admin}');`)
    pg.db(`CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claims',true)::jsonb->>'role' $$`)
    for(const m of ['20261205020000_attendance_people','20261205021000_attendance_clock','20261205021100_attendance_live','20261205021200_attendance_policy','20261205021500_attendance_timesheets','20261205021600_attendance_policy_timesheets','20261205022000_attendance_payroll','20261205022100_payroll_contract_templates','20261205022200_attendance_ordinary_review','20261205022500_attendance_payroll_cutoff','20261205030000_attendance_termination','20261205030100_attendance_closed_time'])pg.db(readFileSync(`supabase/migrations/${m}.sql`,'utf8'))
    pg.db(`INSERT INTO attendance_employees(id,site_id,user_id,display_name,employment_active,enrollment_state,location_id) VALUES('${e}','${site}','${worker}','Staff',true,'active','${branch}')`)
    pg.call(`select attendance_configure_sign('${site}','${branch}',10,-20,100,25,'UTC')`,owner)
    pg.call(`select payroll_calendar('${site}','Example Ltd','USD','UTC',1,2)`,owner)
    pg.db(readFileSync('supabase/migrations/20261207010300_employee_detail.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261207010400_employee_attendance_history.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261207010600_payroll_run_history.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261207010700_payroll_history_period_filter.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261207010800_payroll_history_totals.sql','utf8'))
    // The downstream guard migration needs the accounting schema; the period
    // and accounting suites replay it using the full accounting fixture.
    pg.db(readFileSync('supabase/migrations/20261207010900_payroll_dynamic_periods.sql','utf8'))
  },30000)
  beforeEach(()=>pg.db('TRUNCATE attendance_private.pending_adjustments,attendance_private.pay_template_assignments,attendance_private.pay_templates,attendance_private.pay_remittances,attendance_private.pay_slips,attendance_private.pay_runs,attendance_private.pay_contract_ends,attendance_private.pay_contracts,attendance_timesheet_intervals,attendance_timesheet_approvals,attendance_punches,attendance_corrections'))
  beforeEach(()=>pg.db(`UPDATE attendance_employees SET employment_active=true,enrollment_state='active',last_employment_day=NULL WHERE id='${e}'`))

  it('scopes profile and punch history to the employee and keeps contract terms owner-only', () => {
    const profile = (s: string, employee: string) => `attendance_employee_profile('${s}','${employee}')`
    const history = (employee: string, offset = 0) => `attendance_employee_punches('${site}','${employee}',${offset})`
    const contract = `payroll_employee_setup('${site}','${e}')`
    pg.call(assign(), owner)
    pg.db(`INSERT INTO attendance_employees(id,site_id,display_name,employment_active,enrollment_state,pending_reason) VALUES
      ('${uid(99)}','${other}','Foreign staff',true,'pending','unclaimed'),('${uid(98)}','${site}','Applicant',false,'pending','review');
      INSERT INTO attendance_punches(site_id,employee_id,location_id,request_id,recorded_by,policy_version,action,recorded_at,time_zone)
      SELECT '${site}','${e}','${branch}',gen_random_uuid(),'${worker}',1,'in',stamp,'UTC'
      FROM unnest(array['2024-01-01 00:00Z','2024-01-15 10:00Z','2024-01-31 00:00Z']::timestamptz[]) stamp`)
    expect(JSON.parse(pg.call(`select ${profile(site,e)}`,admin))).toMatchObject({ id:e, display_name:'Staff', branch_name:'North' })
    expect(pg.call(`select ${profile(site,uid(99))} is null and ${profile(site,uid(98))} is null`,owner)).toBe('t')
    expect(() => pg.call(`select ${profile(other,uid(99))}`,owner)).toThrow('Not authorized')
    expect(() => pg.call(`select ${profile(site,e)}`,worker)).toThrow('Not authorized')
    expect(() => pg.call(`select ${history(uid(99))}`,owner)).toThrow('Not authorized')
    expect(() => pg.call(`select ${history(e)}`,worker)).toThrow('Not authorized')
    expect(() => pg.call(`select ${history(e)}`,owner,'anon')).toThrow('permission denied')
    expect(JSON.parse(pg.call(`select ${history(e)}`,admin)).map((row: { recordedAt: string }) => row.recordedAt.slice(0,10)))
      .toEqual(['2024-01-31','2024-01-15','2024-01-01'])
    expect(JSON.parse(pg.call(`select ${history(e,1)}`,owner))).toHaveLength(2)
    expect(() => pg.call(`select ${history(e,-1)}`,owner)).toThrow('Invalid page')
    expect(() => pg.call(`select ${contract}`,admin)).toThrow('Payroll owner required')
    expect(JSON.parse(pg.call(`select ${contract}`,owner)).employees).toEqual([
      expect.objectContaining({ id:e, assignments:[expect.objectContaining({ rate:20 })] }),
    ])
    pg.db(`DELETE FROM attendance_employees WHERE id IN ('${uid(98)}','${uid(99)}')`)
  })
  afterAll(()=>pg.stop())
  it('filters saved weeks, bounds the page and restricts history to the owner',()=>{
    pg.db(`INSERT INTO attendance_private.pay_runs(site_id,period_start,currency,state,revision,snapshot)
      SELECT '${site}', '2024-01-01'::date + 7*i, 'USD', CASE WHEN i=0 THEN 'closed' ELSE 'draft' END, 'revision',
        jsonb_build_object('periodEnd', '2024-01-07'::date + 7*i, 'payDate', '2024-01-09'::date + 7*i,
          'employees', '[{"name":"Private payroll detail"}]'::jsonb, 'gross', 105, 'net', 100, 'withholding', 5, 'contribution', 7)
      FROM generate_series(0,26) AS i`)
    const history=(state='all',offset=0,target=site)=>`select payroll_run_history('${target}','${state}',${offset})`
    const rows=JSON.parse(pg.call(history(),owner))
    expect(rows).toHaveLength(26)
    const closed = {period:'2024-01-01',periodEnd:'2024-01-07',payDate:'2024-01-09',state:'closed',currency:'USD',
      employeeCount:1,gross:105,net:100,withholding:5,contribution:7}
    const draft = {...closed,period:'2024-01-08',periodEnd:'2024-01-14',payDate:'2024-01-16',state:'draft'}
    expect(rows[0]).toEqual({...draft,period:'2024-07-01',periodEnd:'2024-07-07',payDate:'2024-07-09'})
    expect(JSON.parse(pg.call(history('all',25),owner))).toEqual([draft,closed])
    expect(JSON.parse(pg.call(history('closed'),owner))).toEqual([closed])
    expect(()=>pg.call(history('draft'),admin)).toThrow('Payroll owner required')
    expect(()=>pg.call(history('all',0,other),owner)).toThrow('Not authorized')
    expect(()=>pg.call(history(),owner,'anon')).toThrow('permission denied')
    expect(()=>pg.call(history('paid'),owner)).toThrow('Invalid payroll history filters or page')
    const inPeriod=(state:string)=>`select payroll_run_history('${site}','${state}',0,'2024-01-07','2024-01-08')`
    expect(JSON.parse(pg.call(inPeriod('all'),owner))).toEqual([draft,closed])
    expect(JSON.parse(pg.call(inPeriod('closed'),owner))).toEqual([closed])
    expect(()=>pg.call(inPeriod('all'),worker)).toThrow('Not authorized')
  })
  closedTimeCases({pg,site,other,owner,worker,e,branch,assign,read})
  it.each([[8,1,0],[9,0,1]])('batch reviews %ih against the contract; never auto-approves excess time',(hours,approved,exceptions)=>{
    pg.call(assign().replace('NULL,2400,NULL,120','480,2400,120,360'),owner)
    for(const [action,hour] of [['in','08'],['out',String(8+hours)]])pg.db(`INSERT INTO attendance_punches(site_id,employee_id,location_id,request_id,recorded_by,policy_version,action,recorded_at,time_zone) VALUES('${site}','${e}','${branch}',gen_random_uuid(),'${worker}',1,'${action}','2024-01-01 ${hour}:00Z','UTC')`)
    const sql=`select attendance_validate_ordinary_week('${site}','${start}')`
    expect(()=>pg.call(sql,worker)).toThrow();expect(JSON.parse(pg.call(sql,owner))).toMatchObject({approvedDays:approved,reviewEmployees:exceptions})
    expect(JSON.parse(pg.call(sql,owner)).approvedDays).toBe(0);expect(pg.db('select count(*) from attendance_punches')).toBe('2')
  })
  it('reuses contract rules without copying another employee rate or reclassifying its term type',()=>{
    const source=pg.call(assign('hourly',20,start,'2024-01-01'),owner)
    const template=pg.call(`select payroll_template_save('${site}','${source}','Weekly team v1')`,owner)
    const use=`select payroll_template_assign('${site}','${template}','${e}','2024-01-02','2024-01-07',30,'Different rate')`
    expect(()=>pg.call(use,admin)).toThrow();pg.call(use,owner);work(2,2)
    const b=read().snapshot.employees[0];expect(b.gross).toBe(60);expect(b.lines[1].contract).toMatchObject({rate:30,contract_type:'Permanent',weekly_cap:120})
    expect(()=>pg.call(use,owner)).toThrow('Overlapping');expect(()=>pg.call(`select * from payroll_templates('${other}')`,owner)).toThrow('Payroll owner required')
  })
  it('processes only a due authorized week and produces a draft, never a slip or payment',()=>{
    const dispatch=()=>JSON.parse(pg.call('select payroll_process_cutoffs()',owner,'service_role'))
    expect(dispatch()).toEqual({processed:0,failed:0})
    pg.call(assign('fixed',700),owner);pg.call(`select payroll_configure_cutoff('${site}','${start}',true)`,owner)
    expect(()=>pg.call('select payroll_process_cutoffs()',owner)).toThrow('permission denied')
    expect(dispatch()).toEqual({processed:1,failed:0})
    expect(pg.db(`select state||':'||(snapshot->>'gross')::numeric::integer from attendance_private.pay_runs where period_start='${start}'`)).toBe('draft:700')
    expect(pg.db('select count(*) from attendance_private.pay_slips')).toBe('0')
    pg.call(`select payroll_configure_cutoff('${site}','${start}',true)`,owner);expect(dispatch().processed).toBe(1)
    expect(pg.db('select count(*) from attendance_private.pay_runs')).toBe('1')
    pg.call(`select payroll_configure_cutoff('${site}',NULL,false)`,owner);expect(dispatch().processed).toBe(0)
  })
  it('pays all approved overtime, reconciles to released personal slips and independently settles liabilities',async()=>{
    pg.call(assign(),owner);for(let d=1;d<=5;d++)work(d,8);work(6,4,8,east)
    const draft=read();expect(draft.snapshot).toMatchObject({blocked:false,gross:920,net:828,withholding:92,contribution:46});expect(draft.snapshot.employees[0].lines[0].segments.at(-1)).toMatchObject({extra:240,flagged:120})
    expect(pg.call('select payroll_my_slips()',worker)).toBe('[]');await Promise.all([1,2].map(()=>pg.concurrent(licenseActor(review(draft.revision),owner))))
    const slip=JSON.parse(pg.call('select payroll_my_slips()',worker))[0].id
    const personal=JSON.parse(pg.call(`select payroll_my_slip('${slip}')`,worker)).statement;expect(personal.net).toBe(828);expect(personal.lines[0]).not.toHaveProperty('segments')
    expect(pg.call(`select payroll_my_slip('${slip}')`,owner)).toBe('');expect(pg.db('select count(*) from attendance_private.pay_slips')).toBe('1')
    const remit=(kind:string,amount:number,ref:string)=>`select payroll_remit('${site}','${draft.run}','${e}','${kind}',${amount},'2024-01-10','${ref}')`
    expect(pg.call(remit('wages',800,'bank1'),owner)).toBe(pg.call(remit('wages',800,'bank1'),owner));expect(()=>pg.call(remit('wages',29,'bank2'),owner)).toThrow('exceeds')
    expect(()=>pg.call(remit('wages',20,'bank1'),owner)).toThrow('Conflicting');pg.call(remit('withholding',92,'tax'),owner);expect(read().remittances).toHaveLength(2)
    expect(()=>pg.db("update attendance_private.pay_runs set snapshot='{}'" )).toThrow('Immutable');expect(()=>pg.db('delete from attendance_private.pay_slips')).toThrow('Immutable')
  })
  it('pays full and prorated fixed salaries without hours and blocks stale review and overlaps',()=>{
    pg.call(assign('fixed',2000,start,'2024-01-04'),owner);const partial=read();expect(partial.snapshot.gross).toBe(1142.86)
    pg.call(assign('fixed',2000,'2024-01-05'),owner);expect(()=>pg.call(review(partial.revision),owner)).toThrow('changed');expect(read().snapshot.gross).toBe(2000)
    expect(()=>pg.call(assign(),owner)).toThrow('Overlapping');read(read().revision);expect(()=>pg.call(assign(),owner)).toThrow()
  })
  it('splits overnight work at an effective rate change and blocks missing hourly inputs',()=>{
    pg.call(assign('hourly',20,start,'2024-01-01'),owner);pg.call(assign('hourly',30,'2024-01-02'),owner)
    expect(read().snapshot.blocked).toBe(true);work(1,8,22);expect(read().snapshot).toMatchObject({gross:220,blocked:false})
  })
  it('preserves independent contract type, supports open-ended terms and an audited rate replacement',()=>{
    const first=pg.call(assign('fixed',700).replace("'2024-01-07','fixed'","NULL,'fixed'"),owner)
    pg.call(`select payroll_end_contract('${site}','${first}','2024-01-03','Rate change')`,owner);pg.call(assign('hourly',30,'2024-01-04'),owner);work(5,4)
    const lines=read().snapshot.employees[0].lines;expect(lines.map((l:{contract:{contract_type:string,basis:string}})=>[l.contract.contract_type,l.contract.basis])).toEqual([['Permanent','fixed'],['Permanent','hourly']]);expect(read().snapshot.gross).toBe(420)
  })
  it('accepts a real approved timesheet, never treating the underlying unapproved receipts as payroll inputs',()=>{
    pg.call(assign(),owner)
    for(const [action,hour] of [['in','08'],['out','16']]) pg.db(`INSERT INTO attendance_punches(site_id,employee_id,location_id,request_id,recorded_by,policy_version,action,recorded_at,time_zone) VALUES('${site}','${e}','${branch}',gen_random_uuid(),'${worker}',1,'${action}','2024-01-01 ${hour}:00Z','UTC')`)
    const before=read();expect(before.snapshot).toMatchObject({gross:0,blocked:true})
    const args=`'${site}','${e}','${branch}','${start}'`;const ts=JSON.parse(pg.call(`select attendance_timesheet_review(${args})`,owner))
    const {approvalId:approval}=JSON.parse(pg.call(`select attendance_timesheet_approve(${args},'${ts.revision}')`,owner))
    const after=read();expect(after.snapshot).toMatchObject({blocked:false,gross:160});expect(after.snapshot.employees[0].lines[0].segments[0].evidence.approval_id).toBe(approval);expect(()=>read(before.revision)).toThrow('changed')
  })
  it('flags both daily and weekly cap crossings once across branches, never truncating earnings',()=>{
    pg.call(assign().replace('NULL,2400,NULL,120','480,2400,120,360'),owner);work(1,10);work(2,10);work(3,6);work(3,5,14,east);work(4,9)
    const l=read().snapshot.employees[0].lines[0];expect(l).toMatchObject({ordinaryMinutes:1920,extraMinutes:480,gross:880});expect(l.segments[3]).toMatchObject({overDailyCap:60,overWeeklyCap:60,flagged:60});expect(l.segments[4]).toMatchObject({overDailyCap:0,overWeeklyCap:60,flagged:60})
  })
  it('reports missing terms for active employees even after prior dated terms expire',()=>{
    pg.db(`UPDATE attendance_employees SET created_at='2023-01-01' WHERE id='${e}'`);pg.call(assign('fixed',700,'2023-12-01','2023-12-31'),owner)
    expect(read().snapshot.employees[0].issues).toContain('Missing effective contract')
  })
  it('blocks simultaneous attempts to over-remit and prevents cross-identity access to a released slip',async()=>{
    pg.call(assign('fixed',100),owner);const r=read(read().revision);const slip=JSON.parse(pg.call('select payroll_my_slips()',worker))[0].id
    const attempt=(ref:string)=>licenseActor(`select payroll_remit('${site}','${r.run}','${e}','wages',60,'2024-01-10','${ref}')`,owner)
    const results=await Promise.allSettled(['transfer A','transfer B'].map(ref=>pg.concurrent(attempt(ref))));expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1)
    pg.db(`UPDATE attendance_employees SET user_id='${admin}' WHERE id='${e}'`);try{for(const u of [admin,worker])expect(pg.call(`select payroll_my_slip('${slip}')`,u)).toBe('')}finally{pg.db(`UPDATE attendance_employees SET user_id='${worker}' WHERE id='${e}'`)}
  })
  it('blocks time without terms and unapproved clock events; rejects other roles and direct table reads',()=>{
    work(1,8);expect(read().snapshot.employees[0].issues).toContain('Missing effective contract');pg.call(assign(),owner)
    pg.db(`INSERT INTO attendance_punches(id,site_id,employee_id,location_id,request_id,recorded_by,policy_version,action,recorded_at,time_zone) VALUES(gen_random_uuid(),'${site}','${e}','${branch}',gen_random_uuid(),'${worker}',1,'in','2024-01-03 08:00Z','UTC')`)
    const b=read();expect(b.snapshot.employees[0].issues).toContain('Unapproved or unresolved time');expect(()=>read(b.revision)).toThrow('blocked')
    for(const u of [worker,admin])expect(()=>pg.call(review(),u)).toThrow();expect(()=>pg.call(`select payroll_setup('${other}')`,owner)).toThrow();expect(()=>pg.call('table attendance_private.pay_runs',owner)).toThrow('permission denied')
    expect(()=>pg.call('select payroll_my_slips()',worker,'anon')).toThrow('permission denied')
  })
  const terminate=(day="'2024-01-03'")=>`select attendance_terminate_employment('${e}',${day},'Confirmed by HR')`
  const status=()=>JSON.parse(pg.call(`select attendance_my_status('${site}')`,worker))
  it.each(['2024-01-07','9999-12-31'])('prorates %s salary through the explicit last day and invalidates a stale review',end=>{
    pg.call(assign('fixed',700,start,end),owner);const draft=read()
    pg.call(terminate(),admin)
    expect(status()).toMatchObject({employmentActive:false,enrollmentState:'deactivated'})
    expect(()=>read(draft.revision)).toThrow('changed'); const updated=read()
    expect(updated.snapshot).toMatchObject({blocked:false,gross:300});expect(read(updated.revision).state).toBe('closed')
    expect(pg.db('select ends from attendance_private.pay_contracts')).toBe(end)
    expect(pg.db(`select count(*) from attendance_enrollment_events where actor_id='${admin}' and reason='Last employment day 2024-01-03: Confirmed by HR'`)).not.toBe('0')
    expect(JSON.parse(pg.call(`select payroll_review('${site}','2024-01-08')`,owner)).snapshot.employees).toEqual([])
  })
  it('excludes prepublished future assignments; rejects newly assigned later terms but admits legitimate earlier wages',()=>{
    const id=pg.call(assign('fixed',700,'2024-01-08','2024-01-21'),owner)
    const template=pg.call(`select payroll_template_save('${site}','${id}','Later terms')`,owner)
    pg.call(terminate(),admin)
    expect(()=>pg.call(`select payroll_template_assign('${site}','${template}','${e}','2024-01-04','2024-01-07',10,'Later work')`,owner)).toThrow('confirmed employment')
    expect(()=>pg.call(assign('fixed',700,start,'2024-01-04'),owner)).toThrow('confirmed employment')
    pg.call(assign('hourly',20,start,'2024-01-03'),owner);work(3,2)
    expect(read().snapshot).toMatchObject({blocked:false,gross:40})
    work(4,2);const blocked=read();expect(blocked.snapshot.employees[0].issues).toContain('Worked time outside contract');expect(()=>read(blocked.revision)).toThrow('blocked')
  })
  it.each(['fixed','hourly'])('protects frozen %s earnings and slips without preventing payment after departure',basis=>{
    pg.call(assign(basis,700,start,'2024-01-05'),owner);if(basis==='hourly')work(4,1)
    const closed=read(read().revision); const slip=JSON.parse(pg.call('select payroll_my_slips()',worker))[0].id
    const original=pg.call(`select payroll_my_slip('${slip}')`,worker)
    expect(()=>pg.call(terminate(),admin)).toThrow('conflicts with closed payroll');expect(status().employmentActive).toBe(true)
    pg.call(terminate(basis==='hourly'?"'2024-01-04'":"'2024-01-05'"),admin)
    expect(read()).toEqual(closed);expect(pg.call(`select payroll_my_slip('${slip}')`,worker)).toBe(original)
    expect(pg.call(`select payroll_remit('${site}','${closed.run}','${e}','wages',1,'2024-01-10','Prior wages')`,owner)).toBeTruthy()
  })
  it('blocks release for legacy undated finite employment; attendance-only deactivation does not stop salary',()=>{
    pg.call(assign('fixed',700),owner)
    pg.call(`select attendance_decide_enrollment('${e}','deactivated',null,'Stop clock only')`,admin)
    expect(read().snapshot).toMatchObject({blocked:false,gross:700})
    pg.db(`update attendance_employees set employment_active=false where id='${e}'`)
    const legacy=read();expect(legacy.snapshot.employees[0].issues).toContain('Confirm employment and last employment day with HR');expect(()=>read(legacy.revision)).toThrow('blocked')
    pg.call(terminate(),admin);expect(read().snapshot).toMatchObject({blocked:false,gross:300});expect(()=>pg.call(terminate(),admin)).toThrow('No employment end')
  })
  it('requires authorized, finite, explicit nonfuture date and rejects the undated RPC',()=>{
    expect(()=>pg.call(terminate(),worker)).toThrow('Not authorized');expect(()=>pg.call(terminate(),worker,'anon')).toThrow('permission denied')
    for(const day of ['null',"'infinity'",'current_date+2'])expect(()=>pg.call(terminate(day),admin)).toThrow('Select the last employment day')
    expect(()=>pg.call(`select attendance_decide_enrollment('${e}','terminated',null,'Stop')`,admin)).toThrow('Explicit last employment day required')
    expect(status().employmentActive).toBe(true)
  })
  it('does not silently omit a historically eligible employee with missing terms after termination',()=>{
    pg.db(`update attendance_employees set employment_active=false,enrollment_state='deactivated',created_at='2023-01-01Z' where id='${e}'`)
    expect(read().snapshot.employees[0].issues).toContain('Confirm employment and last employment day with HR')
    pg.call(terminate(),admin)
    expect(read().snapshot.employees[0].issues).toContain('Missing effective contract')
    pg.call(assign('fixed',700,start,'2024-01-03'),owner);expect(read().snapshot).toMatchObject({blocked:false,gross:300})
  })
  it('serializes a contested termination and close: never both full weekly pay and an earlier confirmed end',async()=>{
    pg.call(assign('fixed',700),owner);const draft=read()
    const results=await Promise.allSettled([pg.concurrent(licenseActor(terminate(),admin)),pg.concurrent(licenseActor(review(draft.revision),owner))])
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1)
    if(results[0].status==='fulfilled')expect(read().snapshot.gross).toBe(300)
    else {expect(status().employmentActive).toBe(true);expect(read().state).toBe('closed');expect(read().snapshot.gross).toBe(700)}
  })
})
