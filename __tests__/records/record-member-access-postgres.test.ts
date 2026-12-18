/** @jest-environment node */
import { isolatedPostgres, migration, postgresAvailable, uuid } from "../security/isolated-postgres"
import { key, preparePreviewFixture } from "./record-member-preview-fixture"

if (!postgresAvailable && process.env.REQUIRE_REAL_POSTGRES === "1") throw new Error("Local PostgreSQL required")
const candidate = migration("20261218220000_record_member_previews.sql")
const list = (doc = 30) => `public.list_record_access_members(${key(doc)})`
const previews = (site = 10) => `public.read_my_shared_records(${key(site)})`
const enabled = "record_access_private.enabled_sites"
const grants = "record_access_private.member_grants"
;(postgresAvailable ? describe : describe.skip)("scoped member previews on disposable socket-only PostgreSQL", () => {
  const pg = isolatedPostgres()
  const actor = (sql: string, user = 1) => pg.call(sql, uuid(user))
  const deny = (call: string, user = 1) => expect(() => actor(call, user)).toThrow(/Record access unavailable|Team member unavailable/)
  const count = (user = 3, site = 10) => actor(`SELECT count(*) FROM ${previews(site)}`, user)
  const binding = (member = 103) => actor(`SELECT binding FROM ${list()} WHERE member_id=${key(member)}`)
  const revision = (member = 103, doc = 30) => Number(actor(`SELECT acl_revision FROM ${list(doc)} WHERE member_id=${key(member)}`))
  const edit = (member = 103, grant = true, token = uuid(member), doc = 30, version = doc===30 ? revision(member) : 0) =>
    `SELECT public.set_record_member_access(${key(doc)},${key(member)},'${token}',${version},${grant})`
  const changeMember = (sql: string, member = 103) => pg.db(`UPDATE site_members SET ${sql} WHERE id=${key(member)}`)
  beforeAll(() => {
    pg.start(); preparePreviewFixture(pg.db)
    expect(pg.db("SHOW listen_addresses")).toBe("")
    pg.db("CREATE FUNCTION empty_record_trash(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false'")
    expect(() => pg.db(candidate)).toThrow(/bulk purge requires a separate compatibility review/)
    expect(pg.db("SELECT to_regnamespace('record_access_private') IS NULL,to_regrole('record_preview_reader') IS NULL")).toBe("t|t")
    pg.db("DROP FUNCTION empty_record_trash(uuid)"); pg.db(candidate)
    expect(pg.db(`SELECT count(*) FROM ${enabled}`)).toBe("0")
  }, 30_000)
  afterAll(() => pg.stop())
  beforeEach(() => {
    pg.db(`TRUNCATE ${enabled},${grants}; INSERT INTO ${enabled} VALUES (${key(10)})`)
  })

  it("requires explicit database opt-in; disable also gates existing grants without blocking revoke", () => {
    pg.db(`DELETE FROM ${enabled}`); expect(actor(`SELECT count(*) FROM ${list()}`)).toBe("0"); deny(edit())
    pg.db(`INSERT INTO ${enabled} VALUES (${key(10)})`); actor(edit()); expect(count()).toBe("1")
    pg.db(`DELETE FROM ${enabled}`); expect(count()).toBe("0"); deny(edit()); expect(actor(`SELECT explicit_access,can_grant FROM ${list()}`)).toBe("t|f")
    actor(edit(103,false)); expect(pg.db(`SELECT count(*) FROM ${grants} WHERE granted`)).toBe("0")
    for (const role of ["anon", "authenticated", "service_role"]) {
      expect(pg.db(`SELECT has_schema_privilege('${role}','record_access_private','USAGE'),
        pg_has_role('${role}','record_preview_reader','MEMBER'),pg_has_role('${role}','record_access_reader','MEMBER')`)).toBe("f|f|f")
      expect(() => pg.call(`INSERT INTO ${enabled} VALUES (${key(10)})`, uuid(1), role)).toThrow(/permission denied/)
      if (role !== "authenticated") for (const sql of [`SELECT * FROM ${list()}`,edit(),`SELECT * FROM ${previews()}`]) {
        expect(() => pg.call(sql, uuid(1), role)).toThrow(/permission denied/)
      }
    }
  })

  it("grants one current member one preview, never raw file fields, jobs, graph payload or writer visibility", () => {
    expect(count()).toBe("0"); actor(edit(),2); actor(edit())
    const projection = () => JSON.parse(actor(`SELECT to_jsonb(p) FROM ${previews()} p`,3))
    expect(projection()).toEqual({ record_id: uuid(30), title: "Native document", body: "A short description." })
    expect([count(1),count(4),count(5),count(3,11)]).toEqual(["0","0","0","0"])
    const legacy = `SELECT user_can(${key(10)},'update'),(SELECT count(*) FROM records),
      (SELECT count(*) FROM record_diagram_nodes),(SELECT count(*) FROM record_embedding_jobs)`
    for (const role of ["authenticated", "fixture_legacy_actor"]) expect(pg.call(legacy,uuid(3),role)).toBe("t|0|0|0")
    expect(actor(`UPDATE records SET title='Must not change' WHERE id=${key(30)} RETURNING title`,3)).toBe("")
    expect(actor(`SELECT title FROM records WHERE id=${key(30)}`)).toBe("Native document")
    // Existing/future restrictive policies still apply on the scoped read.
    pg.db(`CREATE POLICY future_guard ON records AS RESTRICTIVE FOR SELECT TO authenticated USING (id<>${key(30)})`)
    try { expect(count()).toBe("0") } finally { pg.db("DROP POLICY future_guard ON records") }
    pg.db(`UPDATE records SET title='fixture.invalid',description='![image](https://fixture.invalid/signed/a)' WHERE id=${key(30)}`)
    expect(projection()).toEqual({ record_id: uuid(30), title: null, body: null })
    pg.db(`UPDATE records SET title='Native document',description='A short description.' WHERE id=${key(30)}`)
    actor(edit(103,false),2); expect(count()).toBe("0")
    // Revoking a direct grant does not remove independent assignment.
    pg.db(`UPDATE records SET relations=jsonb_build_object('assignee',${key(3)}::text) WHERE id=${key(30)}`)
    actor(edit()); actor(edit(103,false)); expect(count()).toBe("0"); expect(actor("SELECT id FROM records",3)).toBe(uuid(30))
    pg.db(`UPDATE records SET relations='{}' WHERE id=${key(30)}`)
  })

  it("consumes each per-document/member decision exactly once; a revoke tombstone rejects earlier grants and revokes", () => {
    const untouched = revision(); expect(untouched).toBe(0)
    const write = (value: boolean, version: number, who = 1) => actor(edit(103,value,binding(),30,version),who)
    write(true,untouched); const shared = revision(); expect(shared).toBe(1)
    write(false,shared,2); const revoked = revision(); expect(revoked).toBe(2)
    for (const stale of [untouched,shared]) expect(() => write(true,stale)).toThrow(/Sharing decision changed/)
    expect(count()).toBe("0"); expect(revision()).toBe(revoked); expect(revision(104)).toBe(0); expect(revision(103,31)).toBe(0)
    write(true,revoked); expect(() => write(false,shared)).toThrow(/Sharing decision changed/); expect(count()).toBe("1")
    write(false,revision()); const absent = revision(); write(false,absent)
    expect(() => write(true,absent)).toThrow(/Sharing decision changed/); expect(count()).toBe("0")
    expect(pg.db(`SELECT to_regprocedure('public.set_record_member_access(uuid,uuid,uuid,boolean)') IS NULL`)).toBe("t")
  })

  it("refuses new grants to location-limited or ambiguous recipients, including retained restrictions in another workspace", () => {
    const locations = 'site_member_location_restrictions'
    const allowed = () => actor(`SELECT can_grant FROM ${list()} WHERE member_id=${key(103)}`)
    pg.db(`INSERT INTO site_members(id,user_id,site_id,role,status) VALUES (${key(113)},${key(3)},${key(11)},'admin','inactive')`)
    try {
      for (const [site,member] of [[10,103],[11,113]]) {
        const stale = edit(); pg.db(`INSERT INTO ${locations} VALUES (${key(site)},${key(member)},${key(80)})`)
        expect(allowed()).toBe(""); deny(stale); expect(count()).toBe("0")
        pg.db(`DELETE FROM ${locations}`); expect(count()).toBe("0") // No dormant grant is activated.
      }
      changeMember('effective=NULL'); expect(allowed()).toBe(""); deny(edit()); changeMember('effective=true')
      changeMember(`site_id=${key(10)},status='active'`,113); expect(allowed()).toBe(""); deny(edit())
      changeMember(`site_id=${key(11)},status='inactive'`,113)
      actor(edit()); expect(count()).toBe("1"); pg.db(`INSERT INTO ${locations} VALUES (${key(11)},${key(113)},${key(80)})`)
      expect(allowed()).toBe("f"); expect(count()).toBe("0"); deny(edit()); actor(edit(103,false))
      pg.db(`DELETE FROM ${locations}`); expect(count()).toBe("0")
    } finally { pg.db(`DELETE FROM ${locations}; DELETE FROM site_members WHERE id=${key(113)}`) }
  })

  it("authorizes both mutations and the roster using current intrinsic document access, tenant and effective role", () => {
    for (const who of [3,4,5,99]) for (const sql of [`SELECT * FROM ${list()}`,edit(),edit(103,false)]) deny(sql,who)
    for (const sql of [edit(105),edit(105,false),edit(3),edit(103,true,uuid(103),32)]) deny(sql)
    const anonymous = `SET request.jwt.claims='{"sub":"${uuid(1)}","is_anonymous":true}'; `
    deny(anonymous + edit()); deny(anonymous + edit(103,false)); deny(anonymous + `SELECT * FROM ${list()}`)
    changeMember("restrict_to_assigned_only=true",102); actor(edit(102)); expect(count(2)).toBe("1")
    for (const sql of [`SELECT * FROM ${list()}`,edit(),edit(103,false)]) deny(sql,2)
    changeMember("restrict_to_assigned_only=false",102)
    for (const [restricted,clear] of [["blocked_screens='{records}'","blocked_screens='{}'"],
      ["seat=false","seat=true"],["license_suspended=true","license_suspended=false"],["role='marketing'","role='admin'"]]) {
      changeMember(restricted,102); deny(edit(),2); deny(edit(103,false),2); changeMember(clear,102)
    }
  })

  it("suppresses restricted reads at request time and still lets a manager revoke a temporarily ineligible recipient", () => {
    actor(edit()); expect(count()).toBe("1")
    for (const [restricted,clear] of [["blocked_screens='{records}'","blocked_screens='{}'"],
      ["seat=false","seat=true"],["license_suspended=true","license_suspended=false"],["role='unknown'","role='collaborator'"],["effective=NULL","effective=true"]]) {
      changeMember(restricted); expect(count()).toBe("0"); changeMember(clear); expect(count()).toBe("1")
    }
    for (const [table,col,value] of [["records","deleted_at","now()"],["records","source_type","'source'"],
      ["records","source_id","'external'"],["sites","archived_at","now()"]]) {
      const where = table === "sites" ? key(10) : key(30)
      pg.db(`UPDATE ${table} SET ${col}=${value} WHERE id=${where}`); expect(count()).toBe("0"); deny(edit(103,true,uuid(103),30,1))
      pg.db(`UPDATE ${table} SET ${col}=NULL WHERE id=${where}`)
    }
    expect(actor(`SET request.jwt.claims='{"sub":"${uuid(3)}","is_anonymous":true}'; SELECT count(*) FROM ${previews()}`,3)).toBe("0")
    changeMember("seat=false"); deny(edit()); actor(edit(103,false)); changeMember("seat=true"); expect(count()).toBe("0")
  })

  it("pins stale roster choices across identity changes, ABA, manual disable, reinvitation and row-ID reuse", () => {
    for (const [away,back] of [[`user_id=${key(6)}`,`user_id=${key(3)}`],[`site_id=${key(11)}`,`site_id=${key(10)}`],
      ["status='inactive'","status='active'"],["manually_disabled=true","manually_disabled=false"]]) {
      const old = binding(); actor(edit(103,true,old)); changeMember(away); expect(count()).toBe("0"); deny(edit(103,true,old))
      changeMember(back); expect(count()).toBe("0"); const current = binding(); expect(current).not.toBe(old)
      deny(edit(103,true,old)); actor(edit(103,true,current)); deny(edit(103,false,old)); expect(count()).toBe("1")
      actor(edit(103,false,current))
    }
    const old = binding(); actor(edit(103,true,old)); pg.db(`DELETE FROM site_members WHERE id=${key(103)};
      INSERT INTO site_members(id,site_id,user_id,role) VALUES (${key(103)},${key(10)},${key(3)},'collaborator')`)
    expect(count()).toBe("0"); deny(edit(103,true,old)); expect(binding()).not.toBe(old)
    actor(edit(103,true,binding())); expect(count()).toBe("1")
  })
})