/** @jest-environment node */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { available, id, localDatabase } from "./trash-database-fixture"
import { installBulkFixture } from "./bulk-trash-database-fixture"
import { recordsSessions } from "./records-lock-postgres-sessions"

const migration = (name: string) => readFileSync(join(process.cwd(), "supabase/migrations", name + ".sql"), "utf8")
const sidebar = migration("20261216235000_record_category_sidebar_order")
const reparent = migration("20261217020000_record_category_reparent")
const rpc = "public.reparent_record_category_v1"
const key = (n: number) => `'${id(n)}'`
const actor = `SET ROLE authenticated; SET request.jwt.claim.sub=${key(3)};`
const direct = (src: number, dst: number) => `UPDATE record_categories SET parent_category_id=${key(dst)} WHERE id=${key(src)}`

;(available ? describe : describe.skip).each(["original", "private"] as const)("category moves with %s Records fence", lifecycle => {
  const pg = localDatabase()
  let sessions: ReturnType<typeof recordsSessions>
  const version = (n: number) => pg.db(`SELECT updated_at FROM record_categories WHERE id=${key(n)}`)
  const move = (src: number, dst: number, site = 10) =>
    `SELECT ${rpc}(${key(site)},${key(src)},${key(dst)},'${version(src) || "2000-01-01"}','${version(dst) || "2000-01-01"}')`
  const snapshot = (except?: number) => pg.db(`SELECT row_to_json(c) FROM record_categories c ${except ? `WHERE id<>${key(except)}` : ""} ORDER BY id`)

  beforeAll(() => {
    pg.start()
    sessions = recordsSessions(pg.db("SHOW unix_socket_directories"))
  }, 30000)
  afterAll(() => pg.stop())
  afterEach(async () => { await sessions.cleanUp() })
  beforeEach(() => {
    pg.reset()
    installBulkFixture(pg.db, lifecycle)
    pg.db(`ALTER TABLE record_categories ADD created_at timestamptz DEFAULT now();
      CREATE POLICY category_location ON record_categories AS RESTRICTIVE TO authenticated
        USING (NOT public.current_user_has_site_location_restrictions(site_id));
      INSERT INTO record_categories(id,site_id,name,parent_category_id,created_at) VALUES
        (${key(64)},${key(10)},'Destination',NULL,now()),
        (${key(65)},${key(10)},'Positioned',${key(64)},NULL),
        (${key(66)},${key(10)},'Unpositioned',${key(64)},'2000-01-01');`)
    pg.db(sidebar)
    pg.db(`UPDATE record_categories SET sidebar_position=0 WHERE id IN (${key(20)},${key(65)})`)
    pg.db(reparent)
  })

  it("moves the subtree in one write, clears its obsolete position, and leaves every other category and record intact", () => {
    const before = snapshot(20), old = version(20), baseline = move(20, 64)
    const records = pg.db("SELECT row_to_json(r) FROM records r ORDER BY id")
    expect(pg.actor(baseline, 3)).toBe(id(20))
    expect(version(20)).not.toBe(old)
    expect(pg.db(`SELECT parent_category_id,sidebar_position FROM record_categories WHERE id=${key(20)}`)).toBe(`${id(64)}|`)
    expect(pg.actor(`SELECT id FROM record_categories WHERE parent_category_id=${key(64)}
      ORDER BY sidebar_position NULLS LAST, created_at NULLS LAST, id`, 2)).toBe([65,66,20].map(id).join("\n"))
    expect(snapshot(20)).toBe(before)
    expect(pg.db("SELECT row_to_json(r) FROM records r ORDER BY id")).toBe(records)
    const saved = snapshot()
    expect(() => sessions.query(`${actor} ${baseline}`)).toThrow(/40001/)
    expect(() => sessions.query(`${actor} ${move(20,64)}`)).toThrow(/22023/)
    expect(snapshot()).toBe(saved)
  })

  it("compares both exact versions; an intervening parent edit doesn't bless the original gesture", () => {
    const stale = move(20,64)
    pg.actor(`UPDATE record_categories SET name='Updated template' WHERE id=${key(64)}`)
    const before = snapshot()
    expect(() => sessions.query(`${actor} ${stale}`)).toThrow(/40001/)
    expect(snapshot()).toBe(before)
  })

  it("refuses self, descendants and unavailable paths even for non-sidebar callers", () => {
    const before = snapshot()
    for (const destination of [20,21,22,23,99]) {
      expect(() => pg.actor(move(20, destination), 3)).toThrow()
      expect(() => pg.actor(direct(20, destination), 3)).toThrow()
    }
    // The current (visible) destination is invalid if its parent can't be verified.
    pg.db(`CREATE POLICY hidden_ancestor ON record_categories AS RESTRICTIVE FOR SELECT TO authenticated USING (id<>${key(21)})`)
    expect(() => pg.actor(move(64,22))).toThrow()
    expect(() => pg.actor(direct(64,22))).toThrow()
    expect(snapshot()).toBe(before)
  })

  it("rejects an existing corrupt destination cycle without looping or adopting it", () => {
    pg.db(`ALTER TABLE record_categories DISABLE TRIGGER records_category_parent_guard;
      ${direct(20,22)}; ALTER TABLE record_categories ENABLE TRIGGER records_category_parent_guard`)
    expect(() => sessions.query(`${actor} ${move(64,22)}`)).toThrow(/23514/)
  })

  it("requires the signed-in editor's RLS visibility, update policy and current site on both endpoints", () => {
    const sig = `${rpc}(uuid,uuid,uuid,timestamptz,timestamptz)`
    expect(pg.db(`SELECT prosecdef,has_function_privilege('anon','${sig}','EXECUTE'),has_function_privilege('service_role','${sig}','EXECUTE')
      FROM pg_proc WHERE oid='${sig}'::regprocedure`)).toBe("f|f|f")
    const stmt = move(20,64), before = snapshot()
    expect(() => pg.db(`SET ROLE authenticated; ${stmt}`)).toThrow()
    expect(() => pg.actor(`SET request.jwt.claims='{"is_anonymous":true}'; ${stmt}`)).toThrow()
    for (const who of [4,5,6,7]) expect(() => pg.actor(stmt, who)).toThrow()
    expect(() => pg.actor(move(23,64))).toThrow()
    expect(() => pg.actor(move(20,64,11),5)).toThrow()
    pg.db(`CREATE POLICY unwritable ON record_categories AS RESTRICTIVE FOR UPDATE TO authenticated USING (id<>${key(20)})`)
    expect(() => pg.actor(stmt)).toThrow()
    expect(snapshot()).toBe(before)
  })

  it("rejects a source or destination that went to Trash", () => {
    const src = move(64,20), dst = move(20,64)
    pg.actor(`SELECT public.trash_record_category(${key(64)})`)
    const before = snapshot()
    for (const sql of [src,dst]) expect(() => pg.actor(sql,3)).toThrow()
    expect(snapshot()).toBe(before)
  })

  it("serializes reversed moves including a direct editor racing the sidebar", async () => {
    const aToB = move(20,64), bToA = move(64,20)
    const winner = await sessions.connect()
    await winner.execute(`${actor} BEGIN; ${direct(20,64)}`)
    expect(() => sessions.query(`${actor} ${bToA}`)).toThrow(/40001/)
    await winner.execute("COMMIT")
    expect(() => sessions.query(`${actor} ${bToA}`)).toThrow(/40001/)
    expect(() => sessions.query(`${actor} ${move(64,20)}`)).toThrow(/23514/)
    expect(() => sessions.query(`${actor} ${aToB}`)).toThrow(/40001/)
    expect(() => pg.actor(direct(64,20))).toThrow()
  })

  it("rechecks the entire path when concurrent moves would close a cycle without changing either endpoint's version", async () => {
    // Moving Destination under Child makes its own unchanged child a descendant
    // of unchanged Root. Neither version in the losing gesture detects this.
    const loser = move(20,65), winner = await sessions.connect()
    await winner.execute(`${actor} BEGIN; ${move(64,21)}`)
    expect(() => sessions.query(`${actor} ${loser}`)).toThrow(/40001/)
    await winner.execute("COMMIT")
    expect(() => sessions.query(`${actor} ${loser}`)).toThrow(/23514/)
    expect(pg.db(`SELECT parent_category_id IS NULL FROM record_categories WHERE id=${key(20)}`)).toBe("t")
  })

  it("fails fast if either endpoint is row-locked before its writer acquires the site fence", async () => {
    for (const n of [20,64]) {
      const writer = await sessions.connect()
      await writer.execute(`${actor} BEGIN; SELECT id FROM record_categories WHERE id=${key(n)} FOR UPDATE`)
      expect(() => sessions.query(`${actor} SET statement_timeout='1s'; ${move(20,64)}`)).toThrow(/40001/)
      await writer.execute("COMMIT")
    }
    expect(pg.actor(move(20,64),3)).toBe(id(20))
  })

  it("refuses fixed snapshots and multi-row updates that create a cycle", () => {
    for (const stmt of [move(20,64), direct(20,64)]) {
      expect(() => sessions.query(`${actor} BEGIN ISOLATION LEVEL REPEATABLE READ; ${stmt}`)).toThrow(/0A000/)
    }
    const before = snapshot()
    expect(() => pg.actor(`UPDATE record_categories SET parent_category_id=CASE WHEN id=${key(20)} THEN ${key(64)}::uuid
      ELSE ${key(20)}::uuid END WHERE id IN (${key(20)},${key(64)})`)).toThrow()
    expect(snapshot()).toBe(before)
  })
})