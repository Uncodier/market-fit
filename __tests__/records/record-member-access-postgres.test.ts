/** @jest-environment node */
import { available, id, localDatabase } from "./trash-database-fixture"
import { grantTable, key, prepareMemberAccess, sharingMigration } from "./record-member-access-fixture"

const suite = available ? describe : describe.skip
if (!available && process.env.REQUIRE_REAL_POSTGRES === "1") throw new Error("Local PostgreSQL is required")
const list = (doc = 34) => `public.list_record_access_members(${key(doc)})`
const roster = (doc = 34) => `SELECT * FROM ${list(doc)}`
const change = (member = 103, grant = true, doc = 34) =>
  `SELECT public.set_record_member_access(p_record_id=>${key(doc)},p_member_id=>${key(member)},p_granted=>${grant})`
const flags = (member: number) => `SELECT explicit_access,inherited_access FROM ${list()} WHERE member_id=${key(member)}`
const visible = "SELECT id FROM public.records ORDER BY id"
const target = `FROM public.records r WHERE r.id=${key(34)}`
const docCount = `SELECT count(*) ${target}`
const canEdit = `SELECT public.record_can_edit(r) ${target}`
const update = `UPDATE public.records SET title='Edited' WHERE id=${key(34)} RETURNING id`
const trash = `SELECT public.trash_record(${key(34)})`
const graph = "record_diagrams", nodes = "record_diagram_nodes", edges = "record_diagram_edges", jobs = "record_embedding_jobs"
const body = `${key(34)},0,'{}','[]','[]'`
const save = (actor: number) => `SELECT * FROM public.save_my_record_diagram(${key(actor)},${body})`

suite("one-document member access in socket-only PostgreSQL", () => {
  const pg = localDatabase()
  // Include SQLSTATE in denial assertions so an undefined table/function isn't mistaken for an authorization decision.
  const actor = (sql: string, who = 1, role = "authenticated") => pg.actor(`\n\\set VERBOSITY verbose\n${sql}`, who, role)
  const denied = (sql: string, who = 1, role = "authenticated") => expect(() => actor(sql, who, role)).toThrow(/42501/)
  const denyManagement = (who: number, prefix = "") => {
    for (const call of [roster(), change(), change(103, false)]) denied(`${prefix}${call}`, who)
  }
  const snapshot = () => pg.db(`SELECT to_jsonb(r) ${target}`)
  const memberState = (update: string, member = 103) => pg.db(`UPDATE site_members SET ${update} WHERE id=${key(member)}`)
  beforeAll(() => pg.start(), 30000)
  afterAll(() => pg.stop())
  beforeEach(() => { prepareMemberAccess(pg); pg.db(sharingMigration()) })

  it("grants precisely one native document, idempotently, without altering document content, assignments or versions", () => {
    const before = snapshot()
    expect(actor(visible, 3)).toBe("")
    const rows = JSON.parse(actor(`SELECT json_agg(m ORDER BY member_id) FROM ${list()} m`))
    expect(rows.map((r: { member_id: string }) => r.member_id)).toEqual([102,103,106,107,108,109,112].map(id))
    expect(rows[1]).toEqual({ member_id: id(103), display_name: "Team member (00000103)", explicit_access: false, inherited_access: false })
    for (const m of [102,108,109,112]) expect(actor(flags(m))).toBe("f|t")
    actor(change()); actor(change(), 2)
    expect(actor(flags(103))).toBe("t|f")
    expect(pg.db(`SELECT record_id,member_id,site_id,user_id FROM ${grantTable}`)).toBe([34,103,10,3].map(id).join("|"))
    expect(actor(visible, 3)).toBe(id(34)) // Neither its collection sibling nor the foreign-site document.
    expect(actor(canEdit, 3)).toBe("f")
    actor(change(103, false), 2); actor(change(103, false))
    expect(actor(visible, 3)).toBe("")
    expect(actor(flags(103))).toBe("f|f")
    expect(snapshot()).toBe(before)
  })

  it("preserves inherited access on revoke for the creator, assignee, unrestricted collaborator and admin", () => {
    for (const who of [8,9,12,2]) {
      const member = 100 + who
      expect(actor(canEdit, who)).toBe("t")
      actor(change(member)); expect(actor(flags(member))).toBe("t|t")
      actor(change(member, false)); expect(actor(flags(member))).toBe("f|t")
      expect(actor(update, who)).toBe(id(34))
    }
    // Creating/editing a document isn't a mandate to manage its roster.
    for (const who of [8,9,12]) denyManagement(who)
  })

  it("does not turn read access into document, Trash, canvas or job writes", () => {
    actor(change()); const before = snapshot()
    expect(actor(`SELECT user_can(${key(10)},'update'),user_can(${key(10)},'delete')`, 3)).toBe("t|t")
    expect(actor(update, 3)).toBe("")
    expect(actor(`DELETE FROM records WHERE id=${key(34)} RETURNING id`, 3)).toBe("")
    denied(trash, 3)
    for (const [table, count] of [[graph,1],[nodes,2],[edges,1]] as const) {
      expect(actor(`SELECT count(*) FROM ${table}`, 3)).toBe(String(count))
      denied(`DELETE FROM ${table} WHERE record_id=${key(34)}`, 3)
    }
    expect(actor(`SELECT can_access_record_diagram(${key(34)},${key(10)},'update'),
      can_access_record_diagram(${key(34)},${key(11)},'select')`, 3)).toBe("f|f")
    denied(`UPDATE ${nodes} SET title='Not allowed' WHERE id=${key(70)}`, 3)
    denied(`INSERT INTO ${nodes}(record_id,site_id) VALUES (${key(34)},${key(10)})`, 3)
    denied(`SELECT * FROM public.save_record_diagram(${body})`, 3)
    denied(save(1), 3) // A caller-provided owner ID does not grant entry to the writer.
    denied(save(3), 3, "service_role") // The actual service bridge checks the verified actor's record-level authority.
    denied(`SELECT * FROM ${jobs}`, 3)
    // Also exercise effective job RLS in an installation with a table-level read grant.
    pg.db(`GRANT SELECT ON ${jobs} TO authenticated`)
    expect(actor(`SELECT EXISTS(SELECT FROM ${jobs} WHERE record_id=${key(34)})`, 8)).toBe("t")
    expect(actor(`SELECT count(*) FROM ${jobs}`, 3)).toBe("0")
    expect(snapshot()).toBe(before)
    denyManagement(3)
    // Same payload and bridge really do reach the legacy writer for an editor.
    expect(actor(save(8), 1, "service_role")).toBe("1|{}")
    expect(actor(`SELECT revision FROM ${graph} WHERE record_id=${key(34)}`, 3)).toBe("1")
  })

  it("binds management to a signed-in same-site manager, not role claims, document visibility or supplied IDs", () => {
    for (const who of [3,4,5,6,7,99]) denyManagement(who)
    denyManagement(3, `SET request.jwt.claims='{"role":"admin","site_id":"${id(10)}"}'; `)
    denyManagement(1, `SET request.jwt.claims='{"is_anonymous":true}'; `)
    denyManagement(1, `SET request.jwt.claim.sub=''; `)
    for (const doc of [33,99]) { denied(roster(doc)); denied(change(103, true, doc)) }
    for (const m of [3,104,105,120,999]) denied(change(m)) // Account ID, inactive, foreign, pending, missing.
    denied(change(105, false))
    for (const role of ["anon", "service_role"]) {
      for (const call of [roster(), change(), `SELECT public.record_can_edit(NULL::public.records)`]) denied(call, 1, role)
    }
    for (const sql of ["SELECT * FROM public.list_record_access_members(NULL)",
      ...[`NULL,${key(103)},true`, `${key(34)},NULL,true`, `${key(34)},${key(103)},NULL`]
        .map(args => `SELECT public.set_record_member_access(${args})`)]) {
      expect(() => actor(sql)).toThrow(/22023/)
    }
    // Even an admin can be assigned-only. An explicit read is not authority to delegate.
    memberState("restrict_to_assigned_only=true", 102); actor(change(102))
    expect(actor(docCount, 2)).toBe("1"); denyManagement(2)
    expect(pg.db(`SELECT member_id FROM ${grantTable}`)).toBe(id(102))
  })

  it("keeps private grants, helper role and eligible member rows inaccessible to browser and service roles", () => {
    for (const role of ["anon", "authenticated", "service_role"]) {
      expect(pg.db(`SELECT has_schema_privilege('${role}','record_access_private','USAGE'),
        pg_has_role('${role}','record_access_reader','MEMBER')`)).toBe("f|f")
      for (const sql of [`SELECT * FROM ${grantTable}`, `DELETE FROM ${grantTable}`,
        `INSERT INTO ${grantTable}(site_id,record_id,member_id,user_id) VALUES (${key(10)},${key(34)},${key(103)},${key(3)})`,
        "SELECT * FROM record_access_private.eligible_members"]) denied(sql, 1, role)
    }
    expect(pg.db(`SELECT relrowsecurity FROM pg_class WHERE oid='${grantTable}'::regclass`)).toBe("t")
  })

  it.each([
    ["manually_disabled=true", "manually_disabled=false"], ["license_suspended=true", "license_suspended=false"],
    ["blocked_screens='{records}'", "blocked_screens='{}'"], ["has_seat=false", "has_seat=true"],
  ])("suppresses dormant grants for %s; managers can revoke them and they cannot restore themselves", (off, on) => {
    memberState(off); expect(actor(flags(103))).toBe(""); denied(change())
    memberState(on); actor(change()); memberState(off)
    expect(actor(docCount, 3)).toBe("0"); expect(actor(flags(103))).toBe("t|f"); denied(change())
    memberState(on); expect(actor(docCount, 3)).toBe("1")
    memberState(off); actor(change(103, false)); memberState(on)
    expect(actor(docCount, 3)).toBe("0"); expect(actor(flags(103))).toBe("f|f")
    memberState(off, 102); denyManagement(2)
  })

  it("intersects grant reads and manager probes with actual RLS, screen capabilities and location scope", () => {
    actor(change())
    for (const [off,on] of [["restricted=true","restricted=false"], ["global_location_restricted=true","global_location_restricted=false"],
      ["can_select=false","can_select=true"]]) {
      for (const who of [1,3]) {
        pg.db(`UPDATE actors SET ${off} WHERE user_id=${key(who)}`)
        if (who === 3) expect(actor(docCount, 3)).toBe("0"); else denyManagement(1)
        pg.db(`UPDATE actors SET ${on} WHERE user_id=${key(who)}`)
      }
    }
    expect(actor(`SET request.jwt.claims='{"is_anonymous":true}'; ${docCount}`, 3)).toBe("0")
    pg.db(`UPDATE sites SET archived_at=now() WHERE id=${key(10)}`)
    expect(actor(docCount, 3)).toBe("0"); denyManagement(1)
    pg.db(`UPDATE sites SET archived_at=NULL WHERE id=${key(10)}`)
    expect(actor(docCount, 3)).toBe("1")
    pg.db(`CREATE POLICY test_record_visibility ON public.records AS RESTRICTIVE FOR SELECT TO authenticated USING(id<>${key(34)})`)
    expect(actor(docCount, 3)).toBe("0"); expect(actor(docCount)).toBe("0"); denyManagement(1)
  })

  it("does not reuse a grant after membership deletion, deactivation or a change of user or site", () => {
    pg.db(`INSERT INTO actors(user_id,site_id,role) VALUES (${key(13)},${key(10)},'collaborator')`)
    for (const [changed, reverted] of [["status='inactive'","status='active'"], [`user_id=${key(13)}`,`user_id=${key(3)}`],
      [`site_id=${key(11)}`,`site_id=${key(10)}`]]) {
      actor(change()); memberState(changed)
      expect(actor(docCount, 3)).toBe("0"); expect(actor(docCount, 13)).toBe("0")
      memberState(reverted)
      expect(actor(docCount, 3)).toBe("0"); expect(actor(flags(103))).toBe("f|f")
    }
    actor(change()); pg.db(`DELETE FROM site_members WHERE id=${key(103)};
      INSERT INTO site_members(id,user_id,site_id,status,role,restrict_to_assigned_only)
        VALUES (${key(153)},${key(3)},${key(10)},'active','collaborator',true)`)
    expect(actor(docCount, 3)).toBe("0"); expect(actor(flags(153))).toBe("f|f"); denied(change())
    expect(pg.db(`SELECT count(*) FROM ${grantTable}`)).toBe("0")
  })

  it("hides a grant on Trash, restores it only with the document, and excludes source-managed records", () => {
    actor(change()); actor(trash, 2)
    expect(actor(docCount, 3)).toBe("0"); denyManagement(1)
    expect(actor(`SELECT count(*) FROM ${nodes}`, 3)).toBe("0")
    denied(`SELECT public.restore_record(${key(34)})`, 3)
    actor(`SELECT public.restore_record(${key(34)})`)
    expect(actor(docCount, 3)).toBe("1"); expect(actor(flags(103))).toBe("t|f")
    for (const column of ["source_type", "source_id"]) {
      pg.db(`UPDATE records SET ${column}='managed' WHERE id=${key(34)}`)
      expect(actor(docCount, 3)).toBe("0"); denyManagement(1)
      pg.db(`UPDATE records SET ${column}=NULL WHERE id=${key(34)}`)
    }
  })
})

suite("member access migration prerequisites and purge compatibility", () => {
  const pg = localDatabase()
  const signature = "public.save_my_record_diagram(uuid,uuid,bigint,jsonb,jsonb,jsonb)"
  beforeAll(() => pg.start(), 30000)
  afterAll(() => pg.stop())

  function expectRolledBack() {
    expect(pg.db(`SELECT to_regnamespace('record_access_private') IS NULL,
      to_regrole('record_access_reader') IS NULL, to_regprocedure('public.set_record_member_access(uuid,uuid,boolean)') IS NULL,
      to_regprocedure('public.list_record_access_members(uuid)') IS NULL`)).toBe("t|t|t|t")
    expect(pg.actor(docCount, 3)).toBe("0")
  }

  it.each([
    ["missing service bridge", `DROP FUNCTION ${signature}`, /save_my_record_diagram.*does not exist/],
    ["browser-callable bridge", `GRANT EXECUTE ON FUNCTION ${signature} TO authenticated`, /requires restricted diagram writes/],
    ["missing edit hint", `DROP FUNCTION public.record_can_edit(public.records)`, /record_can_edit.*does not exist/],
    ["missing active-row policy", `DROP POLICY records_active_select ON records`, /requires Records RLS/],
    ["changed ownership write policy", `ALTER POLICY records_ownership_update ON records USING(true)`, /query returned no rows/],
  ] as const)("aborts atomically on %s", (_name, drift, error) => {
    prepareMemberAccess(pg); pg.db(drift)
    expect(() => pg.db(sharingMigration())).toThrow(error)
    expectRolledBack()
  })

  it.each(["bulk", "comments"] as const)("admits only the reviewed grant cascade with the %s Trash guard", mode => {
    prepareMemberAccess(pg, mode); pg.db(sharingMigration())
    pg.actor(change()); pg.actor(change(103, true, 31))
    pg.actor(trash)
    const empty = `SELECT public.empty_record_trash(${key(10)})`
    pg.db(`CREATE TABLE extra_grant_child(record_id uuid,member_id uuid,
      FOREIGN KEY (record_id,member_id) REFERENCES ${grantTable} ON DELETE CASCADE)`)
    expect(() => pg.actor(empty)).toThrow(/review of Records foreign keys/)
    pg.db(`DROP TABLE extra_grant_child; CREATE TRIGGER test_delete BEFORE DELETE ON ${grantTable}
      FOR EACH ROW EXECUTE FUNCTION public.guard_record_trash_writes()`)
    expect(() => pg.actor(empty)).toThrow(/review of Records delete triggers/)
    pg.db(`DROP TRIGGER test_delete ON ${grantTable}`)
    expect(JSON.parse(pg.actor(empty)).affected_records).toBe(1)
    expect(pg.db(`SELECT record_id FROM ${grantTable}`)).toBe(id(31))
    expect(pg.actor(visible, 3)).toBe(id(31))
  })

  it("does not replace an unreviewed bulk purge dependency guard", () => {
    prepareMemberAccess(pg, "bulk")
    pg.db(`CREATE OR REPLACE FUNCTION records_lock_private.check_empty_dependencies() RETURNS void LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Unreviewed guard'; END $$`)
    expect(() => pg.db(sharingMigration())).toThrow(/Review the installed Empty Trash dependency guard/)
    expectRolledBack()
  })
})