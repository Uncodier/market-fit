/** @jest-environment node */
import { postgresAvailable, uuid } from "../security/isolated-postgres"
import { key } from "./record-member-preview-fixture"
import { categoryPreviewDatabase, enabled, move, newCategory, newRecord, tree, view } from "./category-preview-postgres-fixture"

if (!postgresAvailable && process.env.REQUIRE_REAL_POSTGRES === "1") throw new Error("Local PostgreSQL required")
const { root, child, leaf, outside, empty, sibling } = tree
const rootCategories = [root,child,leaf,sibling], rootRecords = [30,33,34,41]

;(postgresAvailable ? describe : describe.skip)("category and descendant previews on disposable PostgreSQL", () => {
  const { pg, actor, start, ids, expectScope, member, choose, chooseDocument } = categoryPreviewDatabase()
  beforeEach(() => { start(); pg.db(`INSERT INTO ${enabled} VALUES(${key(10)})`) }, 30_000)
  afterEach(() => pg.stop())

  it("shares only the selected native subtree with one current recipient, without expanding ordinary row or write access", () => {
    const ordinary = `SELECT (SELECT count(*) FROM records),(SELECT count(*) FROM record_diagram_nodes),
      (SELECT count(*) FROM record_embedding_jobs),(SELECT count(*) FROM record_categories)`
    const before = actor(ordinary,3)
    expect(before).toBe("0|0|0|9") // Ordinary category SELECT is site-scoped, not acquired via a share.
    expectScope([],[])
    choose(child,true,103,2)
    expectScope([child,leaf],[30,33])
    for (const user of [1,2,4,5,99]) expectScope([],[],user)
    expectScope([],[],3,11)
    for (const role of ["authenticated","fixture_legacy_actor"]) expect(pg.call(ordinary,uuid(3),role)).toBe(before)
    expect(actor(`UPDATE records SET title='Changed' WHERE id=${key(30)} RETURNING id`,3)).toBe("")
    expect(JSON.parse(actor(`SELECT to_jsonb(p) FROM ${view("records")} p WHERE record_id=${key(30)}`,3)))
      .toEqual({record_id:uuid(30),title:"Native document",body:"A short description."})
    expect(JSON.parse(actor(`SELECT to_jsonb(p) FROM ${view("categories")} p WHERE category_id=${key(child)}`,3)))
      .toEqual({category_id:uuid(child),title:"Child",body:"Saved notes."})
    pg.db(`UPDATE record_categories SET name='fixture.invalid',content_markdown='[private](https://fixture.invalid/file)',
      template_fields='[{"internal":"secret"}]' WHERE id=${key(child)}`)
    expect(JSON.parse(actor(`SELECT to_jsonb(p) FROM ${view("categories")} p WHERE category_id=${key(child)}`,3)))
      .toEqual({category_id:uuid(child),title:null,body:null})
  })

  it("keeps overlapping parent, child, sibling and direct-document decisions independent", () => {
    chooseDocument(30,true); expectScope([],[30])
    choose(root); choose(child); choose(sibling,true,104)
    expectScope(rootCategories,rootRecords); expectScope([sibling],[41],4)
    expect(member(root)).toMatchObject({explicit_access:true,inherited_access:false,acl_revision:1})
    expect(member(child)).toMatchObject({explicit_access:true,inherited_access:true,acl_revision:1})
    expect(member(leaf)).toMatchObject({explicit_access:false,inherited_access:true,acl_revision:0})
    choose(child,false); expectScope(rootCategories,rootRecords)
    expect(member(child)).toMatchObject({explicit_access:false,inherited_access:true,acl_revision:2})
    choose(child); choose(root,false); expectScope([child,leaf],[30,33])
    expect(member(child)).toMatchObject({explicit_access:true,inherited_access:false})
    choose(child,false); expectScope([],[30]); expectScope([sibling],[41],4)
    pg.db(`UPDATE records SET relations=jsonb_build_object('assignee',${key(3)}::text) WHERE id=${key(30)}`)
    chooseDocument(30,false); expectScope([],[]); expect(actor("SELECT id FROM records",3)).toBe(uuid(30))
  })

  it("isolates inherited grants when the same recipient has active memberships in two opted-in workspaces", () => {
    pg.db(`INSERT INTO ${enabled} VALUES(${key(11)});
      INSERT INTO site_members(id,site_id,user_id,role,name) VALUES(${key(113)},${key(11)},${key(3)},'collaborator','Riley')`)
    choose(child); expectScope([child,leaf],[30,33]); expectScope([],[],3,11)
    const authorizeForeign = (grant: boolean) => actor(`SELECT public.set_category_member_access(${key(tree.foreign)},
      member_id,binding,acl_revision,${grant}) FROM public.list_category_access_members(${key(tree.foreign)})
      WHERE member_id=${key(113)}`,5)
    authorizeForeign(true); expectScope([tree.foreign],[32],3,11); expectScope([child,leaf],[30,33])
    expect(actor(`SELECT count(*) FROM public.read_my_shared_categories(NULL,NULL)`,3)).toBe("0")
    choose(child,false); expectScope([],[]); expectScope([tree.foreign],[32],3,11)
    authorizeForeign(false); expectScope([],[],3,11)
  })

  it("intersects every inherited path with category RLS and independently honors restrictive record policies", () => {
    choose(root); expectScope(rootCategories,rootRecords)
    pg.db(`CREATE POLICY recipient_category_filter ON record_categories AS RESTRICTIVE FOR SELECT TO authenticated
      USING (id<>${key(child)} OR auth.uid()<>${key(3)})`)
    expectScope([root,sibling],[34,41]) // The visible grandchild is unreachable from this root.
    chooseDocument(30,true); expectScope([root,sibling],[30,34,41])
    choose(leaf); expectScope([root,leaf,sibling],[30,34,41]) // An independent category anchor still works.
    pg.db(`CREATE POLICY recipient_record_filter ON records AS RESTRICTIVE FOR SELECT TO authenticated
      USING (id<>${key(30)} OR auth.uid()<>${key(3)})`)
    expectScope([root,leaf,sibling],[34,41])
    pg.db("DROP POLICY recipient_category_filter ON record_categories"); expectScope(rootCategories,[33,34,41])
    pg.db("DROP POLICY recipient_record_filter ON records"); expectScope(rootCategories,rootRecords)
  })

  it("evaluates active native edges, lifecycle and current parentage on read, including newly populated empty grants", () => {
    choose(empty); expectScope([empty],[])
    pg.db(`${newCategory(220,empty)}; ${newCategory(221,220)}; ${newRecord(50,221)}`)
    expectScope([empty,220,221],[50])
    actor(move(220,outside),2); expectScope([empty],[])
    actor(move(220,empty),1); expectScope([empty,220,221],[50])
    pg.db(`UPDATE records SET category_id=${key(221)} WHERE id=${key(31)}`); expectScope([empty,220,221],[31,50])
    pg.db(`UPDATE records SET category_id=NULL WHERE id=${key(31)}`); expectScope([empty,220,221],[50])
    choose(root); expectScope([...rootCategories,empty,220,221],[...rootRecords,50])
    for (const [column,value] of [["system_key","'managed'"],["deleted_at","now()"]]) {
      pg.db(`UPDATE record_categories SET ${column}=${value} WHERE id=${key(child)}`)
      expectScope([root,sibling,empty,220,221],[34,41,50])
      pg.db(`UPDATE record_categories SET ${column}=NULL WHERE id=${key(child)}`)
      expectScope([...rootCategories,empty,220,221],[...rootRecords,50])
    }
  })

  it("terminates on a legacy cycle and de-duplicates every reached category and record", () => {
    // Synthetic corruption fixture, not an assertion that supported reparent APIs allow cycles.
    pg.db(move(root,leaf)); choose(child)
    expect(actor(`SET statement_timeout='2s'; SELECT count(*) FROM ${view("categories")}`,3)).toBe("4")
    expectScope(rootCategories,rootRecords)
    choose(leaf); expectScope(rootCategories,rootRecords)
    choose(child,false); expectScope(rootCategories,rootRecords)
    choose(leaf,false); expectScope([],[])
  })

  it("bounds both read projections and keysets by resource UUID, not traversal or insertion order", () => {
    const additional = Array.from({length:25},(_,i) => 300+i)
    pg.db(additional.slice().reverse().map(id => `${newCategory(id,empty)}; ${newRecord(id+100,id)}`).join(";"))
    pg.db(`UPDATE record_categories SET name=repeat('x',210),content_markdown=repeat('y',4010) WHERE id=${key(empty)}`)
    choose(empty)
    expect(actor(`SELECT length(title),length(body) FROM ${view("categories")} WHERE category_id=${key(empty)}`,3)).toBe("200|4000")
    for (const [kind,expected] of [["categories",[empty,...additional]],["records",additional.map(i => i+100)]] as const) {
      const first = ids(kind); expect(first).toEqual(expected.slice(0,21).map(uuid))
      expect(ids(kind,3,10,expected[20])).toEqual(expected.slice(21).map(uuid))
    }
  })
})