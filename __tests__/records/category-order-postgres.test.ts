/** @jest-environment node */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { available, id, localDatabase } from "./trash-database-fixture"
import { installBulkFixture } from "./bulk-trash-database-fixture"
import { recordsSessions } from "./records-lock-postgres-sessions"

const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261216235000_record_category_sidebar_order.sql"), "utf8")
const rpc = "public.reorder_record_categories_v1"
const signature = `${rpc}(uuid,uuid,uuid[],uuid[])`
const key = (n: number | null) => n === null ? "NULL" : `'${id(n)}'`
const ids = (ns: number[]) => `ARRAY[${ns.map(key).join(",")}]::uuid[]`
const call = (expected: number[], ordered: number[], parent: number | null = null, site = 10) =>
  `SELECT row_to_json(r) FROM ${rpc}(${key(site)},${key(parent)},${ids(expected)},${ids(ordered)}) r ORDER BY r.sidebar_position`
const initial = [64, 65, 20, 66], moved = [65, 64, 20, 66]
const orderBy = "sidebar_position ASC NULLS LAST,created_at ASC NULLS LAST,id"
const actor = `SET ROLE authenticated; SET request.jwt.claim.sub='${id(3)}'`

;(available ? describe : describe.skip).each(["original", "private"] as const)("shared Records category order with %s lifecycle", lifecycle => {
  const pg = localDatabase()
  let sessions: ReturnType<typeof recordsSessions>
  beforeAll(() => {
    pg.start()
    sessions = recordsSessions(pg.db("SHOW unix_socket_directories"))
  }, 30000)
  afterAll(() => pg.stop())
  afterEach(async () => { await sessions?.cleanUp() })
  beforeEach(() => {
    pg.reset()
    installBulkFixture(pg.db, lifecycle)
    if (lifecycle === "original") expect(pg.db("SELECT to_regnamespace('records_lock_private') IS NULL")).toBe("t")
    // Match the nullable timestamps in the base schema and the category location policy.
    pg.db(`ALTER TABLE record_categories ADD created_at timestamptz DEFAULT now();
      CREATE POLICY category_location ON record_categories AS RESTRICTIVE TO authenticated
        USING (NOT public.current_user_has_site_location_restrictions(site_id));
      UPDATE record_categories SET created_at='2020-01-01 00:00:00.000002+00' WHERE id=${key(20)};
      INSERT INTO record_categories(id,site_id,name,created_at,parent_category_id) VALUES
        (${key(65)},${key(10)},'B','2020-01-01 00:00:00.000001+00',NULL),
        (${key(64)},${key(10)},'A','2020-01-01 00:00:00.000001+00',NULL),
        (${key(66)},${key(10)},'C',NULL,NULL), (${key(67)},${key(10)},'Child',NULL,${key(20)}),
        (${key(68)},${key(10)},'Trashed',now(),NULL);`)
    pg.actor(`SELECT public.trash_record_category(${key(68)})`)
    pg.db(migration)
  })
  const roots = () => pg.actor(`SELECT id FROM record_categories WHERE site_id=${key(10)} AND parent_category_id IS NULL ORDER BY ${orderBy}`).split("\n")
  const snapshot = (where = "true") => pg.db(`SELECT row_to_json(c) FROM record_categories c WHERE ${where} ORDER BY id`)
  const version = (n: number) => JSON.parse(pg.db(`SELECT to_json(updated_at) FROM record_categories WHERE id=${key(n)}`))

  it("persists the canonical sibling order and returns only changed positions with both exact row versions", () => {
    expect(roots()).toEqual(initial.map(id))
    const original = snapshot()
    expect(pg.actor(call(initial, initial), 3)).toBe("")
    expect(snapshot()).toBe(original)
    const oldVersions = [version(65), version(64)]
    pg.actor(`UPDATE record_categories SET name='Edited elsewhere' WHERE id=${key(65)}`, 2)
    const editedVersion = version(65)
    expect(editedVersion).not.toEqual(oldVersions[0])
    const unaffected = `id NOT IN (${key(64)},${key(65)})`, before = snapshot(unaffected)
    const changes = pg.actor(call(initial, moved), 3).split("\n").map(row => JSON.parse(row))
    expect(changes).toEqual([65,64].map((n, i) => ({ id: id(n), sidebar_position: i,
      previous_updated_at: i === 0 ? editedVersion : oldVersions[1], updated_at: version(n) })))
    expect(changes.every(row => row.previous_updated_at !== row.updated_at)).toBe(true)
    expect(snapshot(unaffected)).toBe(before)
    expect(roots()).toEqual(moved.map(id))
    // A second user sees the first user's order. An old template version is still fenced.
    expect(pg.actor(call(moved, moved), 2)).toBe("")
    expect(pg.actor(`UPDATE record_categories SET name='Lost edit' WHERE id=${key(65)} AND updated_at='${oldVersions[0]}' RETURNING id`)).toBe("")
    expect(pg.db(`SELECT name FROM record_categories WHERE id=${key(65)}`)).toBe("Edited elsewhere")
  })

  it("only orders the active children of the named parent", () => {
    const outside = `id NOT IN (${key(21)},${key(67)})`, before = snapshot(outside)
    expect(pg.actor(call([21,67], [67,21], 20))).not.toBe("")
    expect(pg.actor(`SELECT id FROM record_categories WHERE site_id=${key(10)} AND parent_category_id=${key(20)} ORDER BY ${orderBy}`))
      .toBe([67,21].map(id).join("\n"))
    expect(snapshot(outside)).toBe(before)
  })

  it("handles gaps and equal saved positions, writing no rows already at their target", () => {
    // Restoring or moving a category can give siblings the same saved ordinal.
    pg.db(`UPDATE record_categories SET sidebar_position=CASE WHEN id=${key(64)} THEN 0 ELSE 9 END
      WHERE id=ANY(${ids([64,65,20])})`)
    expect(roots()).toEqual(initial.map(id))
    const untouched = `id NOT IN (${key(65)},${key(20)})`, before = snapshot(untouched)
    const ordered = [64,20,65,66]
    expect(pg.actor(call(initial, ordered)).split("\n").map(row => JSON.parse(row).id)).toEqual([20,65].map(id))
    expect(roots()).toEqual(ordered.map(id))
    expect(snapshot(untouched)).toBe(before)
  })

  it("rejects malformed arrays even for direct RPC callers", () => {
    const before = snapshot()
    for (const bad of ["NULL", "'{}'::uuid[]", `ARRAY[${key(64)},NULL]::uuid[]`,
      `ARRAY[ARRAY[${key(64)},${key(65)}]]::uuid[]`, `'[0:1]={${id(64)},${id(65)}}'::uuid[]`]) {
      expect(() => sessions.query(`${actor}; SELECT * FROM ${rpc}(${key(10)},NULL,${bad},${bad})`)).toThrow(/22023/)
    }
    expect(snapshot()).toBe(before)
  })

  it("rejects incomplete, stale, duplicated, foreign, trashed or non-sibling orders without partial writes", () => {
    const before = snapshot()
    for (const [expected, ordered] of [
      [[64,65], [65,64]], [moved, initial], [initial, [65,65,20,66]], [initial, [65,64,20,23]],
      [[64,65,21,66], [65,64,21,66]], [[64,65,23,66], [65,64,23,66]], [[64,65,68,66], [65,64,68,66]],
    ]) expect(() => pg.actor(call(expected, ordered))).toThrow()
    expect(() => pg.actor(call([21,67], [67,21], 23))).toThrow()
    expect(snapshot()).toBe(before)
  })

  it("requires an authenticated editor with visible siblings, without expanding unrelated table grants", () => {
    const before = snapshot()
    expect(pg.db(`SELECT prosecdef FROM pg_proc WHERE oid='${signature}'::regprocedure`)).toBe("f")
    expect(pg.db(`SELECT has_function_privilege('anon','${signature}','EXECUTE'),
      has_function_privilege('service_role','${signature}','EXECUTE'),
      has_function_privilege('authenticated','${signature}','EXECUTE'),
      has_column_privilege('authenticated','record_categories','updated_at','UPDATE'),
      has_column_privilege('anon','record_categories','sidebar_position','UPDATE')`)).toBe("f|f|t|f|f")
    const save = call(initial, moved)
    expect(() => pg.actor(save, 1, "anon")).toThrow(/permission denied/)
    expect(() => pg.db(`SET ROLE authenticated; ${save}`)).toThrow()
    expect(() => pg.actor(`SET request.jwt.claims='{"is_anonymous":true}'; ${save}`)).toThrow()
    for (const who of [4,5,6,7]) expect(() => pg.actor(save, who)).toThrow()
    // Can see this parent’s children but no longer the parent itself.
    pg.db(`CREATE POLICY hidden_parent ON record_categories AS RESTRICTIVE FOR SELECT TO authenticated USING (id<>${key(20)})`)
    expect(() => pg.actor(call([21,67],[67,21],20))).toThrow()
    expect(snapshot()).toBe(before)
  })

  it("rolls back an entire drop if a visible sibling is not writable under RLS", () => {
    pg.db(`CREATE POLICY blocked_sibling ON record_categories AS RESTRICTIVE FOR UPDATE TO authenticated USING (id<>${key(65)})`)
    const before = snapshot()
    expect(() => pg.actor(call(initial, moved))).toThrow()
    expect(snapshot()).toBe(before)
  })

  it("enforces the 1000-sibling maximum on direct RPC inputs and the actual group, including truncated client reads", () => {
    pg.db(`INSERT INTO record_categories(id,site_id,name,parent_category_id)
      SELECT gen_random_uuid(),${key(10)},'Bound',${key(64)} FROM generate_series(1,1000)`)
    const rows = `SELECT id FROM record_categories WHERE parent_category_id=${key(64)} ORDER BY ${orderBy}`
    const bounded = `ARRAY(${rows} LIMIT 1000)`
    expect(pg.actor(`SELECT count(*) FROM ${rpc}(${key(10)},${key(64)},${bounded},${bounded})`)).toBe("0")
    pg.db(`INSERT INTO record_categories(site_id,name,parent_category_id) VALUES (${key(10)},'Overflow',${key(64)})`)
    for (const group of [bounded, `ARRAY(${rows})`]) {
      expect(() => pg.actor(`SELECT * FROM ${rpc}(${key(10)},${key(64)},${group},${group})`)).toThrow()
    }
    expect(pg.db("SELECT count(*) FROM record_categories WHERE sidebar_position IS NOT NULL")).toBe("0")
  })

  it("rejects a competing drop while the first transaction is open and rejects its stale baseline after commit", async () => {
    const winner = await sessions.connect()
    await winner.execute(`${actor}; BEGIN; ${call(initial, moved)}`)
    // A committed transaction on another site is independent of the winner's fence.
    pg.actor(`INSERT INTO record_categories(site_id,name) VALUES (${key(11)},'Independent')`, 5)
    const loser = call(initial, [20,64,65,66])
    expect(() => pg.actor(loser)).toThrow()
    await winner.execute("COMMIT")
    expect(() => sessions.query(`${actor}; ${loser}`)).toThrow(/40001/)
    expect(roots()).toEqual(moved.map(id))
  })

  it("uses the same fence as category creation so unseen siblings cannot be silently dropped", async () => {
    const creator = await sessions.connect()
    await creator.execute(`${actor}; BEGIN; INSERT INTO record_categories(site_id,name) VALUES (${key(10)},'New sibling')`)
    expect(() => pg.actor(call(initial, moved))).toThrow()
    await creator.execute("COMMIT")
    expect(() => sessions.query(`${actor}; ${call(initial, moved)}`)).toThrow(/40001/)
    expect(pg.db("SELECT count(*) FROM record_categories WHERE sidebar_position IS NOT NULL")).toBe("0")
  })

  it("returns a retryable conflict instead of waiting for a row held before its writer takes the site lock", async () => {
    const writer = await sessions.connect()
    await writer.execute(`${actor}; BEGIN; SELECT id FROM record_categories WHERE id=${key(65)} FOR UPDATE`)
    expect(() => sessions.query(`${actor}; SET lock_timeout='1s'; ${call(initial, moved)}`)).toThrow(/40001/)
    await writer.execute("COMMIT")
    expect(roots()).toEqual(initial.map(id))
    expect(pg.actor(call(initial, moved))).not.toBe("")
  })

  it("refuses a fixed snapshot, even for a no-op", () => {
    expect(() => sessions.query(`${actor}; BEGIN ISOLATION LEVEL REPEATABLE READ; ${call(initial, initial)}`)).toThrow(/0A000/)
  })
})