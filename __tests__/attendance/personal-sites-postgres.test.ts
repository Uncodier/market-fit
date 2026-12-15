/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgres, licensePostgresAvailable, licenseUuid as uuid } from '../security/site-license-postgres'

const pg=licensePostgres(), actor=uuid(1), other=uuid(2)
;(licensePostgresAvailable?describe:describe.skip)('personal attendance profile picker',()=>{
  beforeAll(()=>{
    pg.start()
    pg.db(`CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
      CREATE TABLE sites(id uuid PRIMARY KEY,name text,archived_at timestamptz);
      CREATE TABLE attendance_employees(id uuid PRIMARY KEY,site_id uuid,user_id uuid,display_name text,enrollment_state text,location_id uuid);
      INSERT INTO sites VALUES ('${uuid(3)}','North',NULL),('${uuid(4)}','Archived',now());
      INSERT INTO attendance_employees VALUES ('${uuid(5)}','${uuid(3)}','${actor}','Ana','pending',NULL),('${uuid(6)}','${uuid(4)}','${actor}','Ana','active',NULL),('${uuid(7)}','${uuid(3)}','${other}','Luis','active',NULL);`)
    pg.db(readFileSync('supabase/migrations/20261205020500_attendance_personal_sites.sql','utf8'))
  });afterAll(pg.stop)
  it('only projects the caller’s nonarchived records, including a private pending receipt',()=>{
    expect(pg.call('select site_name || display_name || enrollment_state from attendance_my_sites()',actor)).toBe('NorthAnapending')
    expect(pg.call('select display_name from attendance_my_sites()',other)).toBe('Luis')
    expect(()=>pg.call('select * from attendance_my_sites()',actor,'anon')).toThrow('permission denied')
    expect(()=>pg.call('select * from attendance_employees',actor)).toThrow('permission denied')
  })
})