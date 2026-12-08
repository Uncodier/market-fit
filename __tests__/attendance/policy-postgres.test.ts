/** @jest-environment node */
import { readFileSync } from 'fs'
import { licensePostgres, licensePostgresAvailable, licenseUuid as uuid, licenseActor, licenseFixture } from '../security/site-license-postgres'

const pg=licensePostgres(), [site,other,owner,worker,employee,base,east]=Array.from({length:7},(_,i)=>uuid(i+1))
const q=(s: string | null)=>s===null?'NULL':`'${s}'`
const read=(sql:string, actor=worker)=>JSON.parse(pg.call(`SELECT ${sql}`,actor))
const set=(entry:string|null,exit:string|null,branch:string|null=null,dept:string|null=null,prev:string|null=null,actor=owner)=>
  read(`attendance_set_workforce_rule('${site}',${q(branch)},${q(dept)},${q(entry)},${q(exit)},${q(prev)})`,actor)
let a:string, b:string
const scan=(token:string)=>read(`attendance_resolve_scan('${token}')`)
function punch(token:string,action:string, context=scan(token),fix='10,-20,5,clock_timestamp()',id=uuid(40)) {
  return read(`attendance_confirm_scoped('${token}',1,'${action}','${id}',${fix},${q(context.ruleId)},${q(context.previousId)})`)
}
const status=()=>read(`attendance_remote_status('${site}')`)
const remote=(opening:string,rule:string,id=uuid(60),s=site)=>`attendance_remote_checkout('${s}','${opening}','${rule}','${id}')`

;(licensePostgresAvailable?describe:describe.skip)('scoped workforce checkout in disposable PostgreSQL',()=>{
  beforeAll(()=>{pg.start();pg.db(licenseFixture);pg.db(`CREATE FUNCTION public.current_user_site_role(uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN $1='${site}' AND auth.uid()='${owner}' THEN 'owner' END $$;
    CREATE FUNCTION public.site_user_has_effective_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE TABLE site_member_location_restrictions(site_id uuid,site_member_id uuid);
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
    CREATE TABLE locations(id uuid PRIMARY KEY,site_id uuid REFERENCES sites,name text,is_active boolean,UNIQUE(site_id,id));
    INSERT INTO sites(id,user_id) VALUES('${site}','${owner}'),('${other}','${worker}');
    INSERT INTO locations VALUES('${base}','${site}','North',true),('${east}','${site}','East',true);
    INSERT INTO auth.users(id) VALUES('${worker}'),('${owner}');`)
    for(const m of ['20261205020000_attendance_people','20261205021000_attendance_clock','20261205021100_attendance_live','20261205021200_attendance_policy','20261205021500_attendance_timesheets','20261205021600_attendance_policy_timesheets']) pg.db(readFileSync(`supabase/migrations/${m}.sql`,'utf8'))
    pg.db(`INSERT INTO attendance_employees(id,site_id,user_id,display_name,employment_active,enrollment_state,location_id,department)
      VALUES('${employee}','${site}','${worker}','Worker',true,'active','${base}','Field');`)
    a=read(`attendance_configure_sign('${site}','${base}',10,-20,100,25,'America/Chicago')`,owner).token
    b=read(`attendance_configure_sign('${site}','${east}',20,30,70,20,'Asia/Tokyo')`,owner).token
  },30000)
  afterAll(()=>pg.stop())
  beforeEach(()=>pg.db(`TRUNCATE attendance_punches,attendance_corrections,attendance_private.workforce_rules,attendance_timesheet_intervals,attendance_timesheet_approvals;
    UPDATE auth.users SET deleted_at=NULL,is_anonymous=false; UPDATE sites SET archived_at=NULL; UPDATE locations SET is_active=true;
    INSERT INTO attendance_employee_locations VALUES('${site}','${employee}','${base}'),('${site}','${employee}','${east}') ON CONFLICT DO NOTHING`))
  it('defaults to strict; authorization changes never upgrade an open shift',()=>{
    const original=punch(a,'in');expect(scan(b).nextAction).toBeNull(); expect(status().available).toBe(false)
    expect(()=>punch(b,'out',scan(b),'20,30,5,now()',uuid(42))).toThrow(/checkout branch/)
    const rule=set('assigned','remote');expect(status().available).toBe(false)
    expect(()=>read(remote(original.id,rule.id))).toThrow(); expect(scan(a).nextAction).toBe('out')
  })
  it('resolves branch > department > site, supports removal, rejects stale confirmations and writers',()=>{
    set('assigned','rotating');const dept=set('assigned','remote',null,'Field')
    const ctx=scan(a); expect(ctx.ruleId).toBe(dept.id)
    const branch=set('base','same',base);expect(scan(a).ruleId).toBe(branch.id)
    expect(()=>punch(a,'in',ctx)).toThrow(/changed/);expect(()=>set(null,null,base)).toThrow(/changed/)
    set(null,null,base,null,branch.id);expect(scan(a).ruleId).toBe(dept.id)
    expect(()=>set('base','remote',null,null,null,worker)).toThrow(/authorized/)
    expect(()=>pg.call('TABLE attendance_private.workforce_rules',worker)).toThrow(/permission denied/)
    expect(()=>read(`attendance_workforce_rule('${other}',NULL,NULL)`,owner)).toThrow(/authorized/)
  })
  it('rotating checkout validates the actual sign and both assignments; export keeps the opening branch',()=>{
    const rule=set('assigned','rotating');const opened=punch(a,'in');pg.db(`UPDATE attendance_punches SET recorded_at=now()-interval '1 day 1 hour'`)
    const ctx=scan(b);expect(ctx.nextAction).toBe('out')
    const id=uuid(42), fix="20,30,5,clock_timestamp()-interval '30 seconds'"
    for(const bad of ['10,-20,5,now()','20,30,21,now()',"20,30,5,now()-interval '1 hour'"]) expect(()=>punch(b,'out',ctx,bad,id)).toThrow()
    pg.db(`DELETE FROM attendance_employee_locations WHERE location_id='${base}'`); expect(()=>punch(b,'out',ctx,fix,id)).toThrow()
    pg.db(`INSERT INTO attendance_employee_locations VALUES('${site}','${employee}','${base}')`)
    const before=Date.now(), out=punch(b,'out',ctx,fix,id);expect(Date.parse(out.recordedAt)).toBeGreaterThanOrEqual(before-2)
    expect(out).toMatchObject({openingId:opened.id,locationId:base,scanLocationId:east,ruleId:rule.id,channel:'static_web',timeZone:'Asia/Tokyo'})
    expect(punch(b,'out',ctx,fix,id)).toEqual(out)
    const day=pg.db(`SELECT (recorded_at AT TIME ZONE time_zone)::date FROM attendance_punches WHERE id='${opened.id}'`)
    const key=`'${site}','${employee}','${base}','${day}'`, sheet=read(`attendance_timesheet_review(${key})`,owner)
    expect(sheet.ready).toBe(true);pg.call(`SELECT attendance_timesheet_approve(${key},'${sheet.revision}')`,owner)
    expect(read(`attendance_timesheet_export('${site}','${day}','${day}')`,owner)[0]).toMatchObject({location_id:base,start_source_id:opened.id,end_source_id:out.id})
  })
  it('allows remote only for the displayed primary-branch opening; concurrent retries share one server-time receipt',async()=>{
    const rule=set('base','remote');expect(scan(b).nextAction).toBeNull();expect(()=>punch(b,'in')).toThrow()
    const opened=punch(a,'in'), rpc=remote(opened.id,rule.id);expect(status()).toMatchObject({available:true,openingId:opened.id,ruleId:rule.id})
    expect(()=>read(remote(uuid(72),rule.id))).toThrow();expect(()=>read(remote(opened.id,rule.id,uuid(73),other))).toThrow()
    pg.db(`UPDATE auth.users SET is_anonymous=true`);expect(()=>read(rpc)).toThrow();pg.db(`UPDATE auth.users SET is_anonymous=false`)
    const before=Date.now();const receipts=await Promise.all([1,2].map(()=>pg.concurrent(licenseActor(`SELECT ${rpc}`,worker))))
    expect(receipts[0]).toEqual(receipts[1]);const out=JSON.parse(receipts[0]);expect(Date.parse(out.recordedAt)).toBeGreaterThanOrEqual(before-2)
    expect(out).toMatchObject({locationId:base,scanLocationId:null,channel:'remote_web',presenceResult:'remote_authorized',timeZone:'America/Chicago',openingId:opened.id})
    expect(status().available).toBe(false);expect(()=>read(remote(opened.id,rule.id,uuid(73)))).toThrow()
    punch(a,'in',scan(a),undefined,uuid(74));expect(()=>read(remote(opened.id,rule.id,uuid(73)))).toThrow()
  })
  it('rejects changed policy, revoked assignment, archived site and legacy unbound exception requests',()=>{
    const rule=set('base','remote');expect(()=>read(`attendance_confirm_punch('${a}',1,'in',gen_random_uuid(),10,-20,5,now())`)).toThrow()
    const opened=punch(a,'in'), rpc=remote(opened.id,rule.id)
    pg.db(`UPDATE sites SET archived_at=now()`);expect(()=>read(rpc)).toThrow();pg.db(`UPDATE sites SET archived_at=NULL`)
    pg.db(`DELETE FROM attendance_employee_locations WHERE location_id='${base}'`);expect(()=>read(rpc)).toThrow()
    pg.db(`INSERT INTO attendance_employee_locations VALUES('${site}','${employee}','${base}')`)
    set('assigned','same',null,null,rule.id);expect(status().available).toBe(false);expect(()=>read(rpc)).toThrow()
  })
  it('never re-pairs a remote receipt with a different opening after approved missing events split the shift',()=>{
    const rule=set('base','remote');const opened=punch(a,'in');read(remote(opened.id,rule.id))
    pg.db(`UPDATE attendance_punches SET recorded_at=CASE WHEN action='in' THEN '2025-01-01T12:00Z'::timestamptz ELSE '2025-01-01T22:00Z'::timestamptz END`)
    for(const [action,hour] of [['out','16'],['in','17']]) {
      const req=read(`attendance_request_correction('${site}','${base}',NULL,'${action}','2025-01-01T${hour}:00Z','Missing break scan',gen_random_uuid())`)
      read(`attendance_review_correction('${site}','${req.id}','approved','Reviewed break')`,owner)
    }
    const key=`'${site}','${employee}','${base}','2025-01-01'`,sheet=read(`attendance_timesheet_review(${key})`,owner)
    expect(sheet.ready).toBe(false);expect(sheet.rows.filter((r:{issue:string|null})=>r.issue!==null)).toHaveLength(2)
    expect(()=>pg.call(`SELECT attendance_timesheet_approve(${key},'${sheet.revision}')`,owner)).toThrow('resolve')
  })
})
