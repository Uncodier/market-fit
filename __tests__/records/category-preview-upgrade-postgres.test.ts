/** @jest-environment node */
import { postgresAvailable, uuid } from "../security/isolated-postgres"
import { key } from "./record-member-preview-fixture"
import { candidate, categoryPreviewDatabase, enabled, tree } from "./category-preview-postgres-fixture"

if (!postgresAvailable && process.env.REQUIRE_REAL_POSTGRES === "1") throw new Error("Local PostgreSQL required")

;(postgresAvailable ? describe : describe.skip)("extending the versioned document-preview baseline on disposable PostgreSQL", () => {
  const { pg, actor, startBaseline, ids, expectScope, member, choose, chooseDocument } = categoryPreviewDatabase()
  const directState = (doc: number) => actor(`SELECT binding,acl_revision,explicit_access FROM public.list_record_access_members(${key(doc)})
    WHERE member_id=${key(103)}`)
  beforeEach(startBaseline,30_000)
  afterEach(() => pg.stop())

  it("upgrades without changing opt-in, grants, revoke tombstones, binding or legacy intrinsic visibility", () => {
    pg.db(`INSERT INTO ${enabled} VALUES(${key(10)}); UPDATE site_members SET status='inactive' WHERE id=${key(103)};
      UPDATE site_members SET status='active' WHERE id=${key(103)}`)
    chooseDocument(30,true); chooseDocument(31,true); chooseDocument(31,false)
    const grant = directState(30), tombstone = directState(31), binding = grant.split("|")[0]
    expect(binding).not.toBe(uuid(103)); expect(grant).toBe(`${binding}|1|t`); expect(tombstone).toBe(`${binding}|2|f`)
    expect(ids("records")).toEqual([uuid(30)]); expect(actor("SELECT id FROM records",3)).toBe("")
    pg.db(candidate)
    expect(directState(30)).toBe(grant); expect(directState(31)).toBe(tombstone); expectScope([],[30])
    expect(member(tree.root)).toMatchObject({binding,explicit_access:false,acl_revision:0})
    choose(tree.root); expectScope([tree.root,tree.child,tree.leaf,tree.sibling],[30,33,34,41])
    choose(tree.root,false); expectScope([],[30]); expect(actor("SELECT id FROM records",3)).toBe("")
    expect(() => actor(`SELECT public.set_record_member_access(${key(31)},${key(103)},'${binding}',0,true)`)).toThrow(/Sharing decision changed/)
  })

  it.each([
    ["disabled category RLS", "ALTER TABLE record_categories DISABLE ROW LEVEL SECURITY", /category RLS/],
    ["drifted restrictive record policy", "ALTER POLICY records_ownership_select ON records USING(false)", /record preview policy/],
    ["disabled membership invalidation", "ALTER TABLE site_members DISABLE TRIGGER retire_record_member_grants", /reviewed private record preview/],
    ["unreviewed bulk purge", "CREATE FUNCTION empty_record_trash(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false'", /bulk purge requires/],
  ] as const)("rejects %s without a partial category installation", (_label,drift,error) => {
    const reads = () => pg.db("SELECT pg_get_functiondef('record_access_private.my_reads()'::regprocedure)")
    const original = reads()
    pg.db(drift); expect(() => pg.db(candidate)).toThrow(error)
    expect(pg.db(`SELECT to_regclass('record_access_private.category_grants') IS NULL,
      to_regprocedure('public.read_my_shared_categories(uuid,uuid)') IS NULL,
      to_regprocedure('public.list_category_access_members(uuid)') IS NULL,
      to_regprocedure('public.set_category_member_access(uuid,uuid,uuid,integer,boolean)') IS NULL`)).toBe("t|t|t|t")
    expect(reads()).toBe(original); expect(pg.db(`SELECT count(*) FROM ${enabled}`)).toBe("0")
  })
})