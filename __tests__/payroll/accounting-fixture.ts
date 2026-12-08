import { readFileSync } from 'node:fs'
import { licenseFixture, licensePostgres, licenseUuid as id } from '../security/site-license-postgres'

export const [site, other, owner, admin, employee, second, branch] = Array.from({ length: 7 }, (_, i) => id(i + 1))
export const mapping = { gross: '6001', employer: '6002', wages: '2401', withholding: '2402', contribution: '2403', cash: '1010' }
export const pg = licensePostgres()
export function install() {
  pg.start()
  pg.db(licenseFixture)
  pg.db(`CREATE FUNCTION public.current_user_site_role(uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN $1='${site}' AND auth.uid()='${owner}' THEN 'owner' WHEN auth.uid()='${admin}' THEN 'admin' END $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role' $$;
    CREATE FUNCTION public.site_user_has_effective_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE TABLE site_member_location_restrictions(site_id uuid,site_member_id uuid);
    ALTER TABLE sites ADD COLUMN name text DEFAULT 'Test site';
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,phone_confirmed_at timestamptz,banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
    CREATE TABLE locations(id uuid PRIMARY KEY,site_id uuid REFERENCES sites,name text,is_active boolean,UNIQUE(site_id,id));
    INSERT INTO sites(id,user_id) VALUES('${site}','${owner}'),('${other}','${admin}');
    INSERT INTO locations VALUES('${branch}','${site}','Branch',true);
    INSERT INTO auth.users(id) VALUES('${owner}'),('${admin}'),('${employee}'),('${second}');
    CREATE TABLE accounting_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid REFERENCES sites,
      code text,key text,type text,label text,system boolean,active boolean,UNIQUE(site_id,code));
    CREATE TABLE journal_entries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),site_id uuid REFERENCES sites,
      entry_date timestamptz,memo text,source_type text NOT NULL CHECK(source_type IN ('sale','expense','purchase','opening','manual')),
      source_id uuid,idempotency_key text,source_hash text,currency text,status text,updated_at timestamptz DEFAULT now(),UNIQUE(site_id,idempotency_key));
    CREATE TABLE journal_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entry_id uuid REFERENCES journal_entries,
      account_code text,debit numeric,credit numeric,location_id uuid,lead_id uuid,campaign_id uuid,segment_id uuid,
      catalog_item_id uuid,catalog_category_id uuid,company_id uuid);
    CREATE TABLE sales(id uuid); CREATE TABLE transactions(id uuid); CREATE TABLE purchases(id uuid);`)
  for (const file of ['20260929220000_accounting_integrity','20260929220100_accounting_journal_validation','20260929220200_accounting_journal_rpcs',
    '20261205020000_attendance_people','20261205020500_attendance_personal_sites','20261205021000_attendance_clock','20261205021100_attendance_live','20261205021200_attendance_policy',
    '20261205021400_attendance_open_shifts','20261205021500_attendance_timesheets','20261205021600_attendance_policy_timesheets','20261205022000_attendance_payroll',
    '20261205022100_payroll_contract_templates','20261205022200_attendance_ordinary_review','20261205022500_attendance_payroll_cutoff','20261205023000_hr_private',
    '20261205023500_attendance_billing_measurements','20261205024000_payroll_open_obligations','20261205024500_payroll_accounting',
    '20261205025000_hr_roster_preflight','20261205030000_attendance_termination','20261205030100_attendance_closed_time',
    '20261205030200_attendance_correction_queue','20261205030300_attendance_late_approval_reconciliation',
    '20261207010100_attendance_manual_punch','20261207010600_payroll_run_history','20261207010700_payroll_history_period_filter',
    '20261207010800_payroll_history_totals','20261207010900_payroll_dynamic_periods','20261207011000_payroll_period_guards']) {
    pg.db(readFileSync(`supabase/migrations/${file}.sql`, 'utf8'))
  }
  pg.db(`INSERT INTO attendance_employees(id,user_id,site_id,display_name,employment_active,enrollment_state,location_id)
    VALUES('${employee}','${employee}','${site}','Private name A',true,'active','${branch}'),('${second}','${second}','${site}','Private name B',true,'active','${branch}');
    INSERT INTO accounting_accounts(site_id,code,label,type,active,system) SELECT '${site}',code,'Payroll chart',kind,true,false FROM
      (VALUES('6001','expense'),('6002','expense'),('2401','liability'),('2402','liability'),('2403','liability'),('1010','asset'),('2411','liability')) a(code,kind);`)
  pg.call(`select payroll_calendar('${site}','Private employer','USD','UTC',1,2)`,owner)
  for (const person of [employee,second]) pg.call(`select payroll_assign('${site}','${person}','2024-01-01','2024-01-07',
    'fixed',100,1.5,NULL,NULL,NULL,NULL,10,5,'Private terms','Permanent')`,owner)
}
