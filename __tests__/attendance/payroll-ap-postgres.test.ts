/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgres,licensePostgresAvailable,licenseUuid as uuid } from '../security/site-license-postgres'

const pg=licensePostgres(), site=uuid(1), owner=uuid(2), outsider=uuid(3), closed=uuid(4), draft=uuid(5),foreign=uuid(6)
;(licensePostgresAvailable?describe:describe.skip)('restricted payroll projection in accounts payable',()=>{
  beforeAll(()=>{
    pg.start();pg.db(`CREATE SCHEMA attendance_private; CREATE FUNCTION attendance_is_admin(uuid) RETURNS boolean LANGUAGE SQL AS $$ SELECT $1='${site}' AND current_setting('request.jwt.claims',true)::jsonb->>'sub'='${owner}' $$;
      CREATE FUNCTION current_user_site_role(uuid) RETURNS text LANGUAGE SQL AS $$ SELECT CASE WHEN public.attendance_is_admin($1) THEN 'owner' ELSE 'marketing' END $$;
      CREATE TABLE attendance_private.pay_runs(id uuid,site_id uuid,period_start date,currency text,state text,snapshot jsonb);
      CREATE TABLE attendance_private.pay_remittances(site_id uuid,run_id uuid,kind text,amount numeric);
      INSERT INTO attendance_private.pay_runs VALUES ${[[closed,site,'closed'],[draft,site,'draft'],[uuid(7),foreign,'closed']].map(([id,s,state])=>`('${id}','${s}','2026-10-05','USD','${state}','{"net":850,"withholding":150,"contribution":80,"payDate":"2026-10-14"}')`).join(',')};`)
    pg.db(readFileSync('supabase/migrations/20261205024000_payroll_open_obligations.sql','utf8'))
  });afterAll(pg.stop)
  it('recognizes closed-run obligations once; paying staff leaves both statutory balances outstanding',()=>{
    const rows=()=>JSON.parse(pg.call(`select json_agg(t) from payroll_open_obligations('${site}') t`,owner)) as {kind:string;outstanding:number;due_date:string|null}[]
    expect(rows().map(r=>[r.kind,r.outstanding,r.due_date])).toEqual([['contribution',80,null],['wages',850,'2026-10-14'],['withholding',150,null]])
    pg.db(`insert into attendance_private.pay_remittances values('${site}','${closed}','wages',850)`)
    expect(rows().map(r=>r.outstanding)).toEqual([80,150])
    expect(()=>pg.call(`select * from payroll_open_obligations('${site}')`,outsider)).toThrow('Payroll access required')
    expect(()=>pg.call(`select * from payroll_open_obligations('${foreign}')`,owner)).toThrow('Payroll access required')
    expect(()=>pg.call(`select * from payroll_open_obligations('${site}')`,owner,'anon')).toThrow('permission denied')
  })
})