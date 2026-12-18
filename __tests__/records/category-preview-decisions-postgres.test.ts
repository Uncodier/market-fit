/** @jest-environment node */
import { actorSql, postgresAvailable, uuid } from "../security/isolated-postgres"
import { key } from "./record-member-preview-fixture"
import { categoryPreviewDatabase, enabled, list, move, tree, view } from "./category-preview-postgres-fixture"

if (!postgresAvailable && process.env.REQUIRE_REAL_POSTGRES === "1") throw new Error("Local PostgreSQL required")
const { root, child, leaf, empty, outside, sibling } = tree
const denied = /Category access unavailable|Team member unavailable/
const moveDenied = /manager with full category access/i

;(postgresAvailable ? describe : describe.skip)("category sharing decisions on disposable PostgreSQL", () => {
  const { pg, actor, start, expectScope, member, decision, choose, chooseDocument } = categoryPreviewDatabase()
  const change = (sql: string, id = 103) => pg.db(`UPDATE site_members SET ${sql} WHERE id=${key(id)}`)
  const optIn = () => pg.db(`INSERT INTO ${enabled} VALUES(${key(10)})`)
  beforeEach(start, 30_000)
  afterEach(() => pg.stop())

  it("defaults to no grants, keeps private ACL storage non-callable, and permits revoke after workspace disable", () => {
    expect(member(child)).toBeNull(); expect(() => actor(decision(child))).toThrow(denied)
    for (const role of ["anon","authenticated","service_role"]) {
      expect(pg.db(`SELECT has_schema_privilege('${role}','record_access_private','USAGE'),
        has_table_privilege('${role}','record_access_private.category_grants','SELECT'),
        has_table_privilege('${role}','record_access_private.category_grants','INSERT'),
        pg_has_role('${role}','record_preview_reader','MEMBER')`)).toBe("f|f|f|f")
      if (role !== "authenticated") for (const sql of [`SELECT * FROM ${view("categories")}`,`SELECT * FROM ${list(child)}`,decision(child)]) {
        expect(() => pg.call(sql,uuid(1),role)).toThrow(/permission denied/)
      }
    }
    optIn(); choose(child); expectScope([child,leaf],[30,33])
    pg.db(`DELETE FROM ${enabled}`); expectScope([],[])
    expect(member(child)).toMatchObject({explicit_access:true,can_grant:false,acl_revision:1})
    expect(() => actor(decision(child,true,103,uuid(103),1))).toThrow(denied)
    choose(child,false); optIn(); expectScope([],[])
  })

  it("derives the site and rejects unauthorized managers, anonymous sessions and foreign or unavailable targets", () => {
    optIn()
    const roster = `SELECT * FROM ${list(child)}`
    for (const user of [3,4,5,99]) for (const sql of [roster,decision(child),decision(child,false)]) {
      expect(() => actor(sql,user)).toThrow(denied)
    }
    for (const target of [tree.foreign,tree.system,tree.trash,999]) expect(() => actor(decision(target))).toThrow(denied)
    for (const id of [105,3]) expect(() => actor(decision(child,true,id))).toThrow(denied)
    for (const sql of [roster,decision(child),decision(child,false)]) {
      expect(() => actor(`SET request.jwt.claims='{"sub":"${uuid(1)}","is_anonymous":true}'; ${sql}`)).toThrow(denied)
    }
    choose(child); expect(actor(`SET request.jwt.claims='{"sub":"${uuid(3)}","is_anonymous":true}';
      SELECT (SELECT count(*) FROM ${view("categories")}),(SELECT count(*) FROM ${view("records")})`,3)).toBe("0|0")
    // Even an otherwise authorized admin cannot share an empty category with future descendants if assigned-only.
    for (const [off,on] of [["restrict_to_assigned_only=true","restrict_to_assigned_only=false"],
      ["license_suspended=true","license_suspended=false"],["blocked_screens='{records}'","blocked_screens='{}'"],
      ["seat=false","seat=true"],["effective=false","effective=true"],["role='marketing'","role='admin'"]]) {
      change(off,102)
      expect(() => actor(`SELECT * FROM ${list(empty)}`,2)).toThrow(denied)
      expect(() => actor(decision(empty),2)).toThrow(denied); change(on,102)
    }
    choose(empty,true,103,2); expectScope([child,leaf,empty],[30,33])
    pg.db(`UPDATE sites SET archived_at=now() WHERE id=${key(10)}`); expectScope([],[])
  })

  it("requires the manager's own visibility of all native descendants and documents, not just the category row", () => {
    optIn()
    for (const [table,id] of [["records",30],["record_categories",leaf]] as const) {
      pg.db(`CREATE POLICY manager_filter ON ${table} AS RESTRICTIVE FOR SELECT TO authenticated
        USING(auth.uid()<>${key(2)} OR id<>${key(id)})`)
      expect(actor(`SELECT id FROM record_categories WHERE id=${key(root)}`,2)).toBe(uuid(root))
      expect(() => actor(`SELECT * FROM ${list(root)}`,2)).toThrow(denied)
      expect(() => actor(decision(root),2)).toThrow(denied); expectScope([],[])
      pg.db(`DROP POLICY manager_filter ON ${table}`)
    }
    choose(root,true,103,2); expectScope([root,child,leaf,sibling],[30,33,34,41])
  })

  it("blocks ordinary reparent across a direct or inherited sharing boundary while preserving ordinary non-expanding edits", () => {
    optIn(); choose(root)
    expect(actor(`SELECT user_can(${key(10)},'update'),(SELECT count(*) FROM records WHERE id=${key(31)})`,3)).toBe("t|0")
    for (const destination of [root,leaf]) {
      expect(() => actor(move(outside,destination),3)).toThrow(moveDenied)
      expect(pg.db(`SELECT parent_category_id IS NULL FROM record_categories WHERE id=${key(outside)}`)).toBe("t")
      expectScope([root,child,leaf,sibling],[30,33,34,41])
    }
    expect(actor(move(outside,child),2)).toBe(uuid(outside)); expectScope([root,child,leaf,sibling,outside],[30,31,33,34,41])
    expect(actor(move(outside,leaf),3)).toBe(uuid(outside)) // A narrower path under its old parent.
    expect(actor(move(outside),3)).toBe(uuid(outside)); expectScope([root,child,leaf,sibling],[30,33,34,41])
    expect(actor(move(outside,leaf),1)).toBe(uuid(outside)); expectScope([root,child,leaf,sibling,outside],[30,31,33,34,41])
  })

  it("requires a manager when reparenting around an independently restricted intermediate category", () => {
    optIn(); choose(root)
    pg.db(`CREATE POLICY recipient_path ON record_categories AS RESTRICTIVE FOR SELECT TO authenticated
      USING (id<>${key(child)} OR auth.uid()<>${key(4)})`)
    choose(root,true,104); expectScope([root,sibling],[34,41],4)
    expect(() => actor(move(leaf,sibling),3)).toThrow(moveDenied)
    expectScope([root,sibling],[34,41],4)
    actor(move(leaf,sibling),2); expectScope([root,leaf,sibling],[30,34,41],4)
  })

  it("reevaluates each recipient's role, eligibility, location and effective seat at read and grant time", () => {
    optIn(); choose(child)
    for (const [off,on] of [["effective=NULL","effective=true"],["seat=false","seat=true"],
      ["license_suspended=true","license_suspended=false"],["role='unknown'","role='collaborator'"],
      ["blocked_screens='{records}'","blocked_screens='{}'"]]) {
      change(off); expectScope([],[]); expect(member(child)).toMatchObject({explicit_access:true,can_grant:false})
      expect(() => actor(decision(empty))).toThrow(denied)
      change(on); expectScope([child,leaf],[30,33])
    }
    pg.db(`INSERT INTO site_members(id,site_id,user_id,role,status) VALUES(${key(113)},${key(11)},${key(3)},'admin','inactive');
      INSERT INTO site_member_location_restrictions VALUES(${key(11)},${key(113)},${key(90)})`)
    expectScope([],[]); expect(() => actor(decision(empty))).toThrow(denied)
    choose(child,false); pg.db("DELETE FROM site_member_location_restrictions"); expectScope([],[])
  })

  it("retires category and document decisions on rebind, deactivation, disable and member-ID reuse, including ABA", () => {
    optIn()
    for (const [away,back] of [[`user_id=${key(6)}`,`user_id=${key(3)}`],[`site_id=${key(11)}`,`site_id=${key(10)}`],
      ["status='inactive'","status='active'"],["manually_disabled=true","manually_disabled=false"]]) {
      const old = member(child)!.binding
      choose(child); chooseDocument(31,true); expectScope([child,leaf],[30,31,33])
      change(away); expectScope([],[]); expectScope([],[],6); change(back); expectScope([],[])
      expect(member(child)).toMatchObject({acl_revision:0,explicit_access:false}); expect(member(child)!.binding).not.toBe(old)
      expect(() => actor(decision(child,true,103,old))).toThrow(denied)
    }
    const old = member(child)!.binding; choose(child); pg.db(`DELETE FROM site_members WHERE id=${key(103)};
      INSERT INTO site_members(id,site_id,user_id,role) VALUES(${key(103)},${key(10)},${key(3)},'collaborator')`)
    expectScope([],[]); expect(member(child)!.binding).not.toBe(old)
    expect(() => actor(decision(child,true,103,old))).toThrow(denied); choose(child); expectScope([child,leaf],[30,33])
  })

  it("consumes per-category/member revisions exactly once, including overlapping managers, no-op revokes and stale replays", async () => {
    optIn(); const b = member(child)!.binding
    const sql = decision(child,true,103,b,0)
    const results = await Promise.allSettled([1,2].map(user => pg.concurrent(actorSql(sql,uuid(user)))))
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1)
    const failed = results.find(r => r.status === "rejected")
    expect(String(failed?.reason)).toMatch(/Category tree is busy|Sharing decision changed|could not obtain lock/)
    expect(member(child)).toMatchObject({acl_revision:1,explicit_access:true}); expectScope([child,leaf],[30,33])
    expect(member(child,104)!.acl_revision).toBe(0); expect(member(root)!.acl_revision).toBe(0)
    choose(child,false); choose(child,false); expect(member(child)!.acl_revision).toBe(3)
    for (const version of [0,1,2]) for (const grant of [true,false]) {
      expect(() => actor(decision(child,grant,103,b,version))).toThrow(/Sharing decision changed/)
    }
    expectScope([],[]); choose(child); expectScope([child,leaf],[30,33])
  })
})