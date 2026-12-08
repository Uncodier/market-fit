/** @jest-environment node */
import { readFileSync } from 'fs'
import { licensePostgres, licensePostgresAvailable, licenseUuid as uuid, licenseActor, licenseFixture } from '../security/site-license-postgres'

const pg=licensePostgres(), [site,other,owner,worker,employee,branch,east]=Array.from({length:7},(_,i)=>uuid(i+1))
const query=(day='2024-11-02',loc=branch,s=site)=>`SELECT attendance_timesheet_review('${s}','${employee}','${loc}','${day}')`
const sheet=(day?:string,loc?:string)=>JSON.parse(pg.call(query(day,loc),owner))
const approve=(revision:string)=>`SELECT attendance_timesheet_approve('${site}','${employee}','${branch}','2024-11-02','${revision}')`
const exp=(s=site)=>`SELECT attendance_timesheet_export('${s}','2024-11-02','2024-11-03')`
const punch=(id:number,at:string,act:string,loc=branch)=>pg.db(`INSERT INTO attendance_punches(id,site_id,employee_id,location_id,request_id,recorded_by,policy_version,action,recorded_at,time_zone)
 VALUES('${uuid(id)}','${site}','${employee}','${loc}',gen_random_uuid(),'${worker}',1,'${act}','${at}','America/Chicago')`)
const overnight=()=>{punch(10,'2024-11-02 23:00-05','in');punch(11,'2024-11-03 02:00-06','out')}
const fix=(original:string,act:string,at:string)=>JSON.parse(pg.call(`SELECT attendance_request_correction('${site}','${branch}',${original},'${act}','${at}','Time evidence',gen_random_uuid())`,worker)).id
const decide=(id:string,status='approved')=>pg.call(`SELECT attendance_review_correction('${site}','${id}','${status}','Confirmed')`,owner)

;(licensePostgresAvailable ? describe : describe.skip)('timesheet review, close and export in isolated PostgreSQL',()=>{
  beforeAll(()=>{pg.start();pg.db(licenseFixture);pg.db(`CREATE FUNCTION public.current_user_site_role(uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN $1='${site}' AND auth.uid()='${owner}' THEN 'owner' END $$;
    CREATE FUNCTION public.site_user_has_effective_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE TABLE site_member_location_restrictions(site_id uuid,site_member_id uuid);
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
    CREATE TABLE locations(id uuid PRIMARY KEY,site_id uuid REFERENCES sites,name text,is_active boolean,UNIQUE(site_id,id));
    INSERT INTO sites(id,user_id) VALUES('${site}','${owner}'),('${other}','${worker}');
    INSERT INTO locations VALUES('${branch}','${site}','North',true),('${east}','${site}','East',true);
    INSERT INTO auth.users(id) VALUES('${worker}'),('${owner}');`)
    for(const m of ['20261205020000_attendance_people','20261205021000_attendance_clock','20261205021500_attendance_timesheets']) pg.db(readFileSync(`supabase/migrations/${m}.sql`,'utf8'))
    pg.db(`INSERT INTO attendance_employees(id,site_id,user_id,display_name,employment_active,enrollment_state,location_id)
      VALUES('${employee}','${site}','${worker}','Staff',true,'active','${branch}'); INSERT INTO attendance_employee_locations VALUES('${site}','${employee}','${branch}');`)
    for(const loc of [branch,east])pg.call(`SELECT attendance_configure_sign('${site}','${loc}',10,-20,100,25,'America/Chicago')`,owner)
    pg.db(`UPDATE attendance_sign_policies SET configured_at='2024-01-01'`)
  },30000)
  afterAll(()=>pg.stop())
  beforeEach(()=>pg.db(`TRUNCATE attendance_timesheet_intervals,attendance_timesheet_approvals,attendance_punches,attendance_corrections;
    UPDATE attendance_employees SET user_id='${worker}'`))
  it('handles overnight DST and simultaneous duplicate approval; export is immutable and traceable',async()=>{
    overnight(); const v=sheet();expect(v.ready).toBe(true);expect(v.rows[0].minutes).toBe(240);expect(sheet('2024-11-03').rows).toEqual([])
    expect(JSON.parse(pg.call(exp(),owner))).toEqual([])
    const ids=await Promise.all([1,2].map(()=>pg.concurrent(licenseActor(approve(v.revision),owner))))
    expect(ids[0]).toBe(ids[1]);expect(sheet().approval).toBe(ids[0]);const rows=JSON.parse(pg.call(exp(),owner));expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({approval_id:ids[0],work_date:'2024-11-02',minutes:240,classification:'worked',start_source_id:uuid(10),end_source_id:uuid(11)})
    expect(()=>pg.db('UPDATE attendance_timesheet_intervals SET minutes=0')).toThrow('immutable');expect(()=>pg.db('DELETE FROM attendance_timesheet_approvals')).toThrow('immutable')
    expect(()=>punch(90,'2024-11-03 00:01+02','in')).toThrow('immutable')
    expect(()=>decide(fix(`'${uuid(11)}'`,'out','2024-11-03 03:00-06'))).toThrow('immutable');expect(JSON.parse(pg.call(exp(),owner))).toEqual(rows)
  })
  it('applies only approved adjustments and missing events; rejects stale reviews and pending work',()=>{
    punch(10,'2024-11-02 08:00-05','in');expect(sheet().ready).toBe(false)
    const missing=fix('NULL','out','2024-11-02 09:00-05');expect(sheet()).toMatchObject({ready:false,pending:true});decide(missing)
    const before=sheet();expect(before.rows[0]).toMatchObject({minutes:60,end_correction_id:missing})
    const change=fix(`'${uuid(10)}'`,'in','2024-11-02 08:30-05');expect(()=>pg.call(approve(before.revision),owner)).toThrow('resolve');decide(change)
    expect(()=>pg.call(approve(before.revision),owner)).toThrow('resolve');const corrected=sheet();expect(corrected.rows[0]).toMatchObject({minutes:30,start_correction_id:change})
    const noise=fix('NULL','out','2024-11-02 12:00-05');decide(noise,'rejected');expect(sheet().revision).toBe(corrected.revision)
    pg.call(approve(corrected.revision),owner);expect(pg.db(`SELECT recorded_at='2024-11-02 08:00-05' FROM attendance_punches`)).toBe('t')
  })
  it('serializes an earlier correction request against a waiting approval',async()=>{
    overnight();const {revision}=sheet();const request=`SELECT attendance_request_correction('${site}','${branch}','${uuid(11)}','out','2024-11-03 04:00-06','Missed time',gen_random_uuid())`
    const pending=pg.concurrent(licenseActor(`BEGIN; ${request}; SELECT pg_advisory_xact_lock(31001); SELECT pg_sleep(0.4); COMMIT;`,worker))
    for(let attempt=0;attempt<40;attempt++){
      if(pg.db(`SELECT EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND objid=31001 AND granted)`)==='t')break
      await new Promise(res=>setTimeout(res,5))
    }
    await expect(pg.concurrent(licenseActor(approve(revision),owner))).rejects.toThrow('resolve');await pending
    expect(JSON.parse(pg.call(exp(),owner))).toEqual([])
  })
  it('does not pair through repeats, wrong branches, missing, open or tied events',()=>{
    const actions=['out','in','in','out','in','out','in','out','in']; actions.forEach((a,i)=>punch(i+20,`2024-11-02 ${String(i===7?16:i+10).padStart(2,'0')}:00-05`,a,i===5?east:branch))
    expect(sheet().rows.every((r:{minutes:null})=>r.minutes===null)).toBe(true);expect(sheet().ready).toBe(false);expect(sheet(undefined,east).ready).toBe(false)
    expect(()=>pg.call(approve(sheet().revision),owner)).toThrow('resolve')
  })
  it('denies cross-site, non-admin, self-approval, unauthenticated and direct table access',()=>{
    overnight();expect(()=>pg.call(query(),worker)).toThrow();expect(()=>pg.call(exp(other),owner)).toThrow();expect(()=>pg.call(query(undefined,undefined,other),owner)).toThrow()
    expect(()=>pg.call(exp(),owner,'anon')).toThrow();expect(()=>pg.call('SELECT * FROM attendance_timesheet_approvals',worker)).toThrow()
    pg.db(`UPDATE attendance_employees SET user_id='${owner}'`);expect(()=>pg.call(approve(sheet().revision),owner)).toThrow('unavailable')
    expect(()=>pg.call(exp().replace('2024-11-03','2025-11-03'),owner)).toThrow('scope')
  })
})
