import { isolatedPostgres, migration, uuid } from "../security/isolated-postgres"
import { key, preparePreviewFixture } from "./record-member-preview-fixture"

// Synthetic native categories at the reviewed record-preview rollout boundary.
// A fresh socket-only cluster per test also isolates policy/role and lifecycle changes.
export const tree = { root: 200, child: 201, leaf: 202, outside: 203, empty: 204, foreign: 205,
  system: 206, belowSystem: 207, trash: 208, belowTrash: 209, sibling: 210 }
export const enabled = "record_access_private.enabled_sites"
const baseline = migration("20261218220000_record_member_previews.sql")
export const candidate = migration("20261218230000_record_category_previews.sql")
export const allWorkspaces = migration("20261222040000_records_sharing_all_workspaces.sql")
export const list = (category: number) => `public.list_category_access_members(${key(category)})`
export const view = (kind: "categories" | "records", site = 10, after?: number) =>
  `public.read_my_shared_${kind}(p_site_id=>${key(site)},p_after=>${after === undefined ? "NULL" : key(after)})`
export const move = (category: number, parent?: number) => `UPDATE record_categories SET parent_category_id=${
  parent === undefined ? "NULL" : key(parent)} WHERE id=${key(category)} RETURNING id`
export const newCategory = (id: number, parent: number) => `INSERT INTO record_categories(id,site_id,name,parent_category_id)
  VALUES(${key(id)},${key(10)},'New child',${key(parent)})`
export const newRecord = (id: number, category: number) => `INSERT INTO records(id,site_id,category_id,title,created_by_user_id)
  VALUES(${key(id)},${key(10)},${key(category)},'New document',${key(1)})`

export function categoryPreviewDatabase() {
  const pg = isolatedPostgres()
  const actor = (sql: string, user = 1) => pg.call(sql, uuid(user))
  const startBaseline = () => {
    pg.start()
    expect(pg.db("SHOW listen_addresses")).toBe("")
    preparePreviewFixture(pg.db)
    pg.db(`CREATE TABLE record_categories(id uuid PRIMARY KEY,site_id uuid NOT NULL REFERENCES sites,
      parent_category_id uuid,name text NOT NULL,content_markdown text,system_key text,deleted_at timestamptz,
      template_fields jsonb DEFAULT '[]',UNIQUE(id,site_id),
      FOREIGN KEY(parent_category_id,site_id) REFERENCES record_categories(id,site_id));
      ALTER TABLE records ADD COLUMN category_id uuid,
        ADD FOREIGN KEY(category_id,site_id) REFERENCES record_categories(id,site_id) ON DELETE CASCADE;
      ALTER TABLE record_categories ENABLE ROW LEVEL SECURITY;
      CREATE POLICY record_categories_select ON record_categories FOR SELECT TO authenticated USING(user_can(site_id,'select'));
      CREATE POLICY record_categories_update ON record_categories FOR UPDATE TO authenticated
        USING(user_can(site_id,'update')) WITH CHECK(user_can(site_id,'update'));
      CREATE POLICY record_categories_active_select ON record_categories AS RESTRICTIVE FOR SELECT USING(deleted_at IS NULL);
      GRANT SELECT,UPDATE(parent_category_id) ON record_categories TO authenticated;
      INSERT INTO record_categories(id,site_id,parent_category_id,name,content_markdown,system_key,deleted_at) VALUES
      ${[
        [tree.root, null, "Root", "Root notes"], [tree.child, tree.root, "Child", "Saved notes."],
        [tree.leaf, tree.child, "Leaf", "Leaf notes"], [tree.outside, null, "Outside", "Outside notes"],
        [tree.empty, null, "Empty", null], [tree.foreign, null, "Different workspace", null],
        [tree.system, tree.root, "System", null], [tree.belowSystem, tree.system, "Below system", null],
        [tree.trash, tree.root, "Trash", null], [tree.belowTrash, tree.trash, "Below trash", null],
        [tree.sibling, tree.root, "Sibling", null],
      ].map(([id,parent,name,notes]) => `(${key(Number(id))},${key(id === tree.foreign ? 11 : 10)},
        ${parent === null ? "NULL" : key(Number(parent))},'${name}',${notes === null ? "NULL" : `'${notes}'`},
        ${id === tree.system ? "'managed'" : "NULL"},${id === tree.trash ? "now()" : "NULL"})`).join(",")};
      UPDATE records SET category_id=CASE id WHEN ${key(30)} THEN ${key(tree.leaf)}::uuid
        WHEN ${key(31)} THEN ${key(tree.outside)}::uuid ELSE ${key(tree.foreign)}::uuid END;
      ${[[33,tree.child],[34,tree.root],[35,tree.belowSystem],[36,tree.belowTrash],[37,tree.leaf],
        [38,tree.leaf],[39,tree.leaf],[41,tree.sibling]].map(([id,cat]) => newRecord(id,cat)).join("; ")};
      UPDATE records SET source_type='imported' WHERE id=${key(37)};
      UPDATE records SET source_id='external' WHERE id=${key(38)};
      UPDATE records SET deleted_at=now() WHERE id=${key(39)};`)
    pg.db(baseline)
  }
  const start = () => { startBaseline(); pg.db(candidate); pg.db(allWorkspaces) }
  const ids = (kind: "categories" | "records", user = 3, site = 10, after?: number): string[] => {
    const id = kind === "categories" ? "category_id" : "record_id"
    const rows = actor(`SELECT ${id} FROM ${view(kind,site,after)}`,user)
    return rows ? rows.split("\n") : []
  }
  const expectScope = (categories: number[], records: number[], user = 3, site = 10) => {
    expect(ids("categories",user,site)).toEqual(categories.map(uuid).sort())
    expect(ids("records",user,site)).toEqual(records.map(uuid).sort())
  }
  const member = (category: number, who = 103) => {
    const row = actor(`SELECT to_jsonb(m) FROM ${list(category)} m WHERE member_id=${key(who)}`)
    return row ? JSON.parse(row) as {member_id: string; binding: string; acl_revision: number;
      explicit_access: boolean; inherited_access: boolean; can_grant: boolean} : null
  }
  const decision = (category: number, grant = true, who = 103, binding = uuid(who), revision = 0) =>
    `SELECT public.set_category_member_access(p_category_id=>${key(category)},p_member_id=>${key(who)},
      p_binding=>'${binding}',p_expected_revision=>${revision},p_granted=>${grant})`
  const choose = (category: number, grant = true, who = 103, manager = 1) => {
    const row = member(category,who)
    if (!row) throw new Error("Fixture member is not on the category roster")
    return actor(decision(category,grant,who,row.binding,row.acl_revision),manager)
  }
  const chooseDocument = (doc: number, grant: boolean, who = 103) => actor(`SELECT public.set_record_member_access(
    ${key(doc)},member_id,binding,acl_revision,${grant}) FROM public.list_record_access_members(${key(doc)}) WHERE member_id=${key(who)}`)
  return { pg, actor, startBaseline, start, ids, expectScope, member, decision, choose, chooseDocument }
}