/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgres, licensePostgresAvailable, licenseUuid as uuid } from '../security/site-license-postgres'

const pg = licensePostgres()
const [site, other, owner, editor, reader, employee, foreignEmployee, colleague] = Array.from({ length: 8 }, (_, i) => uuid(i+1))
const ctx = `'${site}','${employee}'`
const open = (actor: string, s = site, e = employee) => JSON.parse(pg.call(`select hr_dossier_open('${s}','${e}')`, actor))
const grant = (actor: string, cap: string) => pg.db(`insert into hr_private.capabilities values ('${site}','${actor}','${cap}',now()+interval '1 day','approved-ticket')`)
const pdf = Buffer.from('%PDF-1.7\ntest document\n%%EOF').toString('base64')
const attach = (body = pdf, dates = "null,'2027-01-01'") => `select hr_attach_pdf(${ctx},'contract','Private agreement',${dates},'${body}')`
const define = (k: string) => { pg.call(`select hr_define_field(${ctx},'${k}','Emergency readiness','${k}')`, editor); return pg.db(`select id from hr_private.fields where label='${k}'`) }
const set = (id: string, json: string) => `select hr_set_field(${ctx},'${id}','${json}'::jsonb)`

;(licensePostgresAvailable ? describe : describe.skip)('private HR dossier (socket-only PostgreSQL)', () => {
  beforeAll(() => {
    pg.start()
    pg.install()
    pg.db(`create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean default false,banned_until timestamptz);
      create table locations(site_id uuid,id uuid,is_active boolean,unique(site_id,id));
      create table site_member_location_restrictions(site_id uuid,site_member_id uuid);
      create function current_user_has_site_location_restrictions(uuid) returns boolean language sql as $$select false$$;
      create function site_user_has_effective_access(uuid,uuid) returns boolean language sql as $$select false$$;`)
    pg.db(readFileSync('supabase/migrations/20261205020000_attendance_people.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261205023000_hr_private.sql','utf8'))
    pg.db(readFileSync('supabase/migrations/20261207010500_hr_employee_personal_details.sql','utf8'))
  }, 30000)
  afterAll(() => pg.stop())
  beforeEach(() => {
    pg.db(`truncate hr_private.fields,hr_private.field_values,hr_private.documents,hr_private.audit,hr_private.capabilities;
      truncate public.attendance_employees cascade; truncate site_member_location_restrictions;
      delete from site_members; insert into auth.users(id) values ('${owner}'),('${reader}'),('${editor}') on conflict do nothing;
      update sites set archived_at=null,user_id='${owner}' where id='${site}';
      insert into site_members(site_id,user_id,role,status,email) values ('${site}','${reader}','admin','active','read@example.test'),('${site}','${editor}','admin','active','edit@example.test');
      insert into attendance_employees(id,site_id,display_name,pending_reason) values ('${employee}','${site}','Employee','unclaimed'),('${colleague}','${site}','Other','unclaimed'),('${foreignEmployee}','${other}','Foreign','unclaimed');`)
  })
  it('has no default access or self-grant path, including for the owner, admins and anonymous callers', () => {
    for (const u of [owner,editor,reader]) expect(() => open(u)).toThrow('Dossier unavailable')
    for (const sql of ['select * from hr_private.documents','delete from hr_private.audit','insert into hr_private.capabilities default values']) expect(() => pg.call(sql,owner)).toThrow('permission denied')
    expect(() => pg.call(`select hr_dossier_open(${ctx})`,owner,'anon')).toThrow('permission denied')
    expect(() => pg.call(`select hr_dossier_open(${ctx})`,owner,'service_role')).toThrow('permission denied')
  })
  it('stores personnel contact details separately and requires audited private read and write grants', () => {
    const read = `select hr_employee_personal_details(${ctx})`
    const save = `select hr_save_employee_personal_details(${ctx},'contact@example.test','+1 202 555 0100','1990-09-21','Example address','Contact','+1 202 555 0101')`
    expect(() => pg.call(read,owner)).toThrow('Dossier unavailable')
    grant(reader,'read_fields'); grant(editor,'write_fields')
    expect(JSON.parse(pg.call(read,reader))).toEqual({details:{},canEdit:false})
    expect(() => pg.call(save,reader)).toThrow('Dossier unavailable')
    expect(() => pg.call(save,editor)).toThrow('Dossier unavailable')
    grant(editor,'read_fields')
    pg.call(save,editor)
    expect(JSON.parse(pg.call(read,reader))).toMatchObject({details:{email:'contact@example.test',birth_date:'1990-09-21'},canEdit:false})
    expect(JSON.parse(pg.call(read,editor)).canEdit).toBe(true)
    expect(() => pg.call(read.replace(employee,foreignEmployee),editor)).toThrow('Dossier unavailable')
    expect(() => pg.call(read,editor,'anon')).toThrow('permission denied')
    expect(() => pg.call('select * from hr_private.employee_personal_details',editor)).toThrow('permission denied')
    expect(() => pg.call(save.replace('1990-09-21','9999-09-21'),editor)).toThrow('Invalid birth date')
    expect(pg.db("select count(*) from hr_private.audit where event='save_personal_details' and detail is null")).toBe('1')
  })
  it('rechecks scope, active license, archived site, restricted assignments, revocation and expiry', () => {
    grant(editor,'read_fields'); expect(open(editor).fields).toEqual([])
    expect(() => open(editor,site,foreignEmployee)).toThrow('Dossier unavailable')
    expect(() => open(editor,other,foreignEmployee)).toThrow('Dossier unavailable')
    for (const [restrict, restore] of [
      [`update sites set archived_at=now() where id='${site}'`, 'update sites set archived_at=null'],
      [`update site_members set restrict_to_assigned_only=true`, 'update site_members set restrict_to_assigned_only=false'],
      [`insert into site_member_location_restrictions select site_id,id from site_members`, 'truncate site_member_location_restrictions'],
      [`update auth.users set is_anonymous=true`, 'update auth.users set is_anonymous=false'],
      [`update auth.users set banned_until=now()+interval '1 hour'`, 'update auth.users set banned_until=null'],
      [`update site_members set status='pending'`, `update site_members set status='active'`],
    ]) { pg.db(restrict); expect(() => open(editor)).toThrow('Dossier unavailable'); pg.db(restore) }
    pg.db('delete from hr_private.capabilities'); expect(() => open(editor)).toThrow('Dossier unavailable')
    pg.db(`insert into hr_private.capabilities values('${site}','${editor}','read_fields',now()-interval '1 day','expired')`)
    expect(() => open(editor)).toThrow('Dossier unavailable')
    expect(pg.db("select count(*) from hr_private.audit where event like 'grant_%'")).toBe('3')
  })
  it('enforces types in SQL, keeps definitions private and separates defining, writing, reading and auditing', () => {
    grant(editor,'define_fields'); const id = define('text')
    expect(() => pg.call(set(id,'"private content"'), editor)).toThrow('Dossier unavailable')
    grant(editor,'write_fields'); pg.call(set(id,'"private content"'),editor)
    expect(open(editor).fields[0].value).toBeNull(); expect(open(editor).events).toEqual([])
    grant(reader,'read_fields'); expect(open(reader).fields[0].value).toBe('private content')
    expect(() => pg.call(set(id,'null'),reader)).toThrow('Dossier unavailable')
    for (const [kind, good, invalid] of [['number','12.5','"12"'], ['boolean','false','"false"'], ['date','"2024-02-29"','"2023-02-29"']]) {
      const fid = define(kind); pg.call(set(fid,good),editor); expect(() => pg.call(set(fid,invalid),editor)).toThrow()
    }
    grant(owner,'read_audit'); const audit = open(owner); expect(audit.fields).toEqual([]); expect(audit.events.some((a: { event: string }) => a.event === 'read_fields')).toBe(true)
    expect(JSON.stringify(audit)).not.toContain('private content'); pg.call(set(id,'null'),editor); expect(open(reader).fields.find((f:{ id:string }) => f.id===id).value).toBeNull()
  })
  it('separates PDF upload/download, checks attribution, metadata/bytes, employee boundary and audits each successful download', () => {
    grant(editor,'write_documents'); grant(reader,'read_documents'); grant(owner,'read_fields')
    pg.call(attach(),editor); expect(open(editor).documents).toEqual([]); expect(open(owner).documents).toEqual([])
    const [{ id, ...metadata }] = open(reader).documents
    expect(metadata).toEqual({ kind:'contract', label:'Private agreement', from:null, until:'2027-01-01' })
    const get = (e = employee) => `select hr_download_pdf('${site}','${e}','${id}')`
    expect(pg.call(get(),reader)).toBe(pdf); expect(() => pg.call(get(colleague),reader)).toThrow()
    expect(() => pg.call(get(),editor)).toThrow('Dossier unavailable'); expect(() => pg.call(get(),owner)).toThrow('Dossier unavailable')
    expect(() => pg.call(attach(),reader)).toThrow('Dossier unavailable'); expect(() => pg.call(attach('bm90IGEgUERG'),editor)).toThrow('Invalid PDF')
    expect(() => pg.call(attach(pdf,"'2027-01-02','2027-01-01'"),editor)).toThrow()
    expect(pg.db(`select actor_id from hr_private.audit where event='download_document' and target_id='${id}'`)).toBe(reader)
    expect(pg.db(`select count(*) from hr_private.documents`)).toBe('1')
  })
})
