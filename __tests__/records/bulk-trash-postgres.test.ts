/** @jest-environment node */
import { available, id, localDatabase } from "./trash-database-fixture"
import { installBulkFixture } from "./bulk-trash-database-fixture"
import { recordsSessions } from "./records-lock-postgres-sessions"

const site = id(10), other = id(11)
const bulk = (rpc: string, s = site) => `SELECT public.${rpc}('${s}')`
const restore = bulk("restore_all_record_trash"), empty = bulk("empty_record_trash")
const trash = (n: number) => bulk("trash_record_category", id(n))
const one = (n: number) => bulk("trash_record", id(n))
const counts = (cats: number, recs: number) => ({ site_id: site, affected_categories: cats, affected_records: recs })

;(available ? describe : describe.skip)("bulk Records Trash on disposable PostgreSQL", () => {
  const pg = localDatabase()
  let sessions: ReturnType<typeof recordsSessions>
  beforeAll(() => { pg.start(); sessions = recordsSessions(pg.db("SHOW unix_socket_directories")) }, 30000)
  beforeEach(() => { pg.reset(); installBulkFixture(pg.db) })
  afterEach(async () => { await sessions?.cleanUp() })
  afterAll(() => pg.stop())

  it("restores nested separate batches and standalone records, keeping content and other Trash intact", () => {
    pg.db(`UPDATE record_categories SET content_markdown='collection notes' WHERE id='${id(21)}'`)
    pg.actor(one(32)); pg.actor(trash(21)); pg.actor(trash(20)); pg.actor(trash(23), 5)
    expect(JSON.parse(pg.actor(restore, 2))).toEqual(counts(3, 3))
    expect(JSON.parse(pg.actor(restore))).toEqual(counts(0, 0))
    expect(pg.db(`SELECT content_markdown FROM record_categories WHERE id='${id(21)}'`)).toBe("collection notes")
    expect(pg.db(`SELECT count(*) FROM record_categories WHERE deleted_at IS NOT NULL AND site_id='${other}'`)).toBe("1")
    expect(pg.db("SELECT count(*) FROM records WHERE deletion_batch_id IS NOT NULL OR deletion_root_category_id IS NOT NULL")).toBe("0")
  })

  it("physically removes just the trashed rows and their owned graph, with repeatable zero counts", () => {
    pg.db(`INSERT INTO record_diagrams(record_id,site_id) SELECT id,site_id FROM records;
      INSERT INTO record_diagram_nodes(id,record_id,site_id) VALUES ('${id(50)}','${id(32)}','${site}'),('${id(51)}','${id(32)}','${site}');
      INSERT INTO record_diagram_edges(record_id,site_id,source_node_id,target_node_id)
        VALUES ('${id(32)}','${site}','${id(50)}','${id(51)}');
      INSERT INTO record_embedding_jobs(record_id,site_id,diagram_revision) SELECT id,site_id,0 FROM records;`)
    pg.actor(trash(21)); pg.actor(trash(23), 5)
    expect(JSON.parse(pg.actor(empty, 2))).toEqual(counts(2, 2))
    expect(JSON.parse(pg.actor(empty))).toEqual(counts(0, 0))
    for (const table of ["record_diagrams", "record_embedding_jobs"]) {
      expect(pg.db(`SELECT record_id FROM ${table}`)).toBe(id(30))
    }
    for (const table of ["record_diagram_nodes", "record_diagram_edges", "records_lock_private.empty_ticket"]) {
      expect(pg.db(`SELECT count(*) FROM ${table}`)).toBe("0")
    }
    expect(pg.db("SELECT id FROM record_categories ORDER BY id")).toBe([id(20), id(23)].join("\n"))
    expect(pg.db("SELECT id FROM records")).toBe(id(30))
    // Neither a completed call nor a client-set flag authorizes a direct DELETE.
    pg.actor(`BEGIN; ${empty}; SET LOCAL records.empty_trash='true'; DELETE FROM records; COMMIT`)
    expect(pg.db("SELECT id FROM records WHERE deleted_at IS NOT NULL")).toBe(id(30))
  })

  it("rejects unauthorized callers before disclosing whether Trash is empty", () => {
    pg.db(`UPDATE site_members SET restrict_to_assigned_only=true WHERE user_id='${id(2)}'`)
    for (const sql of [empty, restore]) {
      for (const who of [2, 3, 4, 5, 6, 7]) expect(() => pg.actor(sql, who)).toThrow("access denied")
      expect(() => pg.db(`SET ROLE authenticated; ${sql}`)).toThrow("access denied")
      for (const role of ["anon", "service_role"]) expect(() => pg.actor(sql, 1, role)).toThrow("permission denied")
    }
    for (const role of ["anon", "authenticated", "service_role"]) {
      expect(() => pg.actor(`INSERT INTO records_lock_private.empty_ticket VALUES (pg_current_xact_id(),'${site}')`, 1, role)).toThrow("permission denied")
    }
    for (const role of ["anon", "authenticated"]) {
      expect(pg.db(`SELECT has_table_privilege('${role}','records','TRIGGER') OR
        has_table_privilege('${role}','record_categories','TRUNCATE')`)).toBe("f")
    }
    pg.db(`UPDATE actors SET can_update=false WHERE user_id='${id(1)}'`)
    expect(() => pg.actor(restore)).toThrow("access denied")
    expect(JSON.parse(pg.actor(empty))).toEqual(counts(0, 0))
    pg.db(`UPDATE actors SET can_update=true,can_delete=false WHERE user_id='${id(1)}'`)
    expect(() => pg.actor(empty)).toThrow("access denied")
    expect(JSON.parse(pg.actor(restore))).toEqual(counts(0, 0))
  })

  it("rolls back earlier category restores if a later standalone record lacks its parent", () => {
    pg.db(`SET session_replication_role=replica; UPDATE records SET category_id=NULL WHERE id='${id(30)}'`)
    pg.actor(one(30)); pg.actor(trash(21))
    expect(() => pg.actor(restore)).toThrow("same-site parent")
    expect(pg.db("SELECT count(*) FROM record_categories WHERE deleted_at IS NOT NULL")).toBe("2")
    expect(pg.db("SELECT count(*) FROM records WHERE deleted_at IS NOT NULL")).toBe("3")
  })

  it.each(["foreign", "foreign job", "live child", "live record", "protected category", "protected record", "new cascade", "new trigger", "restrict"])
  ("refuses an unsafe dependency atomically: %s", kind => {
    if (kind === "protected record") pg.db(`UPDATE records SET source_type='robots' WHERE id='${id(31)}'`)
    pg.actor(trash(21))
    // Manufacture inconsistent legacy rows only in this private cluster. Run
    // the RPC normally with all constraints and application guards enabled.
    const legacy: Record<string, string> = {
      foreign: `UPDATE record_categories SET parent_category_id='${id(21)}' WHERE id='${id(23)}'`,
      "foreign job": `INSERT INTO record_embedding_jobs(record_id,site_id,diagram_revision) VALUES ('${id(31)}','${other}',0)`,
      "live child": `UPDATE record_categories SET parent_category_id='${id(22)}' WHERE id='${id(20)}'`,
      "live record": `UPDATE records SET category_id='${id(21)}' WHERE id='${id(30)}'`,
      "protected category": `UPDATE record_categories SET system_key='ai-feedback' WHERE id='${id(22)}'`,
    }
    if (legacy[kind]) pg.db(`SET session_replication_role=replica; ${legacy[kind]}`)
    if (kind === "new cascade") pg.db("CREATE TABLE extra(id uuid REFERENCES record_diagram_edges ON DELETE CASCADE)")
    if (kind === "new trigger") pg.db(`CREATE TRIGGER extra BEFORE DELETE ON record_embedding_jobs
      FOR EACH ROW EXECUTE FUNCTION guard_trashed_record_embedding_job()`)
    if (kind === "restrict") pg.db(`CREATE TABLE extra(id uuid REFERENCES record_categories); INSERT INTO extra VALUES ('${id(21)}')`)
    expect(() => pg.actor(empty)).toThrow(/dependent|system-managed|foreign key|delete triggers/)
    expect(pg.db("SELECT count(*) FROM records WHERE deleted_at IS NOT NULL")).toBe("2")
    expect(pg.db("SELECT count(*) FROM record_categories WHERE deleted_at IS NOT NULL")).toBe("2")
    expect(pg.db("SELECT count(*) FROM records_lock_private.empty_ticket")).toBe("0")
  })

  it("reads fresh state after a racing restore and rejects fixed-snapshot purges", async () => {
    pg.actor(trash(21))
    const restorer = await sessions.connect(), purger = await sessions.connect()
    const actor = `SET ROLE authenticated; SET request.jwt.claim.sub='${id(1)}'`
    await restorer.execute(`${actor}; BEGIN; ${restore}`)
    await purger.execute(actor)
    const result = purger.execute(empty)
    await sessions.waitingOnAdvisory(purger.pid, restorer.pid)
    await restorer.execute("COMMIT")
    expect(JSON.parse(await result)).toEqual(counts(0, 0))
    expect(pg.db("SELECT count(*) FROM records")).toBe("3")
    expect(() => pg.actor(`BEGIN ISOLATION LEVEL REPEATABLE READ; ${empty}`)).toThrow("READ COMMITTED")
  })
})