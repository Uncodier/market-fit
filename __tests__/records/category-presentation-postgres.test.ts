/** @jest-environment node */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { RECORD_CATEGORY_COVER_PRESETS } from "@/app/records/lib/category-presentation"
import { available, id, localDatabase } from "./trash-database-fixture"
import { installBulkFixture } from "./bulk-trash-database-fixture"
import { recordsSessions } from "./records-lock-postgres-sessions"

const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261217030000_record_category_presentation.sql"), "utf8")
const table = "records_presentation_private.category_comments"
const key = (n: number) => `'${id(n)}'`
const read = (n: number) => `SELECT body,is_mine FROM public.list_record_category_comments_v1(${key(n)})`
const post = (n: number, text = "'note'") => `SELECT body,is_mine FROM public.add_record_category_comment_v1(${key(n)},${text})`
const trash = (n: number) => `SELECT public.trash_record_category(${key(n)})`
const preset = (value: string) => `UPDATE record_categories SET cover_preset=${value} WHERE id=${key(21)} RETURNING cover_preset`

;(available ? describe : describe.skip).each(["original", "private"] as const)("category presentation with %s Trash", lifecycle => {
  const pg = localDatabase()
  let sessions: ReturnType<typeof recordsSessions>
  beforeAll(() => { pg.start(); sessions = recordsSessions(pg.db("SHOW unix_socket_directories")) }, 30000)
  afterAll(() => pg.stop())
  afterEach(async () => { await sessions.cleanUp() })
  beforeEach(() => {
    pg.db("DROP SCHEMA IF EXISTS records_presentation_private CASCADE")
    pg.reset(); installBulkFixture(pg.db, lifecycle)
    // Invoker SELECT/UPDATE must intersect the target category's own policies.
    pg.db(`DROP POLICY categories_all ON record_categories;
      CREATE POLICY readable ON record_categories FOR SELECT TO authenticated USING (public.user_can(site_id,'select'));
      CREATE POLICY writable ON record_categories FOR UPDATE TO authenticated USING (public.user_can(site_id,'update'));
      CREATE POLICY location_scope ON record_categories AS RESTRICTIVE TO authenticated USING (NOT public.current_user_has_site_location_restrictions(site_id));`)
    pg.db(migration)
  })

  it("accepts only allowlisted covers or removal, using the existing versioned single-column grant", () => {
    expect(pg.db(`SELECT cover_preset IS NULL FROM record_categories WHERE id=${key(21)}`)).toBe("t")
    const baseline = pg.db(`SELECT updated_at FROM record_categories WHERE id=${key(21)}`)
    for (const value of RECORD_CATEGORY_COVER_PRESETS) expect(pg.actor(preset(`'${value}'`), 3)).toBe(value)
    expect(pg.actor(preset("NULL"), 3)).toBe("")
    expect(pg.db(`SELECT updated_at>'${baseline}' FROM record_categories WHERE id=${key(21)}`)).toBe("t")
    expect(() => pg.actor(preset("'url(https://example.invalid)'"))).toThrow(/check constraint/)
    for (const who of [4, 5, 6, 7]) expect(pg.actor(preset("'mist'"), who)).toBe("")
    expect(pg.db("SELECT has_column_privilege('authenticated','record_categories','cover_preset','INSERT'), has_table_privilege('authenticated','record_categories','UPDATE')")).toBe("f|f")
  })

  it("links visible same-site images, bounds their position and detaches deleted assets", () => {
    pg.db(`CREATE TABLE assets(id uuid PRIMARY KEY, site_id uuid, file_type text, canvas_import_source_id uuid);
      GRANT SELECT ON assets TO authenticated;
      ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
      CREATE POLICY visible ON assets FOR SELECT USING (id <> ${key(85)});
      INSERT INTO assets VALUES (${key(81)},${key(10)},'image/png',null), (${key(82)},${key(11)},'image/png',null),
        (${key(83)},${key(10)},'video/mp4',null), (${key(84)},${key(10)},'image/png',${key(80)}),
        (${key(85)},${key(10)},'image/png',null);`)
    pg.db(readFileSync(join(process.cwd(), "supabase/migrations/20261219000100_record_category_cover_assets.sql"), "utf8"))
    const set = (n: number, pos = 70) => `UPDATE record_categories SET cover_asset_id=${key(n)},cover_position=${pos} WHERE id=${key(21)} RETURNING cover_position`
    for (const n of [82,83,84,85]) expect(() => pg.actor(set(n))).toThrow(/Cover image unavailable/)
    expect(() => pg.actor(set(81,101))).toThrow(/check constraint/)
    expect(pg.actor(set(81))).toBe("70")
    expect(() => pg.actor(preset("'mist'"))).toThrow(/check constraint/)
    pg.db(`DELETE FROM assets WHERE id=${key(81)}`)
    expect(pg.actor(preset("'mist'"))).toBe("mist")
  })

  it("attributes comments in PostgreSQL, allows readers to read but not post, and inherits category visibility", () => {
    expect(pg.actor(post(21), 3)).toBe("note|t")
    expect(pg.actor(read(21), 3)).toBe("note|t")
    expect(pg.actor(read(21), 7)).toBe("note|f")
    expect(pg.db(`SELECT author_id FROM ${table}`)).toBe(id(3))
    expect(() => pg.actor(post(21), 7)).toThrow(/row-level security/)
    for (const who of [4, 5, 6]) {
      expect(() => pg.actor(read(21), who)).toThrow(/unavailable/)
      expect(() => pg.actor(post(21), who)).toThrow(/row-level security/)
      expect(pg.actor(`SELECT count(*) FROM ${table}`, who)).toBe("0")
    }
    pg.db(`CREATE POLICY unwritable_category ON record_categories AS RESTRICTIVE FOR UPDATE TO authenticated USING (id<>${key(21)})`)
    expect(() => pg.actor(post(21), 3)).toThrow(/row-level security/)
    pg.db(`CREATE POLICY hidden_category ON record_categories AS RESTRICTIVE FOR SELECT TO authenticated USING (id<>${key(21)})`)
    expect(() => pg.actor(read(21), 3)).toThrow(/unavailable/)
    expect(pg.actor(`SELECT count(*) FROM ${table}`, 3)).toBe("0")
  })

  it("does not allow anonymous sessions, spoofed columns, unbounded bodies, editing or direct removal", () => {
    for (const rpc of [read(21), post(21)]) {
      for (const role of ["anon", "service_role"]) expect(() => pg.actor(rpc, 1, role)).toThrow(/permission denied/)
      expect(() => pg.db(`SET ROLE authenticated; ${rpc}`)).toThrow(/security|unavailable/)
      expect(() => pg.actor(`SET request.jwt.claims='{"is_anonymous":true}'; ${rpc}`)).toThrow(/security|unavailable/)
    }
    for (const value of ["''", "E'  \\t\\n'", "repeat('x',2001)"]) expect(() => pg.actor(post(21, value))).toThrow(/check constraint/)
    for (const [column, value] of [["author_id", key(1)], ["created_at", "now()"], ["id", key(75)]]) {
      expect(() => pg.actor(`INSERT INTO ${table}(category_id,body,${column}) VALUES (${key(21)},'not allowed',${value})`, 3)).toThrow(/permission denied/)
    }
    for (const sql of [`UPDATE ${table} SET body='rewrite'`, `DELETE FROM ${table}`, `TRUNCATE ${table}`]) {
      expect(() => pg.actor(sql)).toThrow(/permission denied/)
    }
  })

  it("reads at most the latest 50 comments for one category, ordered even on timestamp ties", () => {
    pg.db(`INSERT INTO ${table}(id,body,category_id,author_id,created_at)
      SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid, n::text,${key(21)},${key(1)},'2026-01-01' FROM generate_series(1,51) n;`)
    pg.actor(post(20, "'separate category'"))
    expect(pg.actor(read(21)).split("\n")).toEqual(Array.from({ length: 50 }, (_, i) => `${51 - i}|t`))
  })

  it("returns comments only while their parent is active; restore recovers them and the cover unchanged", () => {
    pg.actor(preset("'mist'")); pg.actor(post(21)); pg.actor(trash(20))
    expect(() => pg.actor(read(21))).toThrow(/unavailable/)
    expect(() => pg.actor(post(21))).toThrow(/row-level security/)
    expect(pg.actor(preset("NULL"))).toBe("")
    pg.actor(`SELECT public.restore_record_category(${key(20)})`)
    expect(pg.actor(read(21))).toBe("note|t")
    expect(pg.actor(`SELECT cover_preset FROM record_categories WHERE id=${key(21)}`)).toBe("mist")
  })

  it("cannot append during a racing subtree trash and does not change the category version on append", async () => {
    const version = () => pg.actor(`SELECT updated_at FROM record_categories WHERE id=${key(21)}`)
    const old = version(); pg.actor(post(21)); expect(version()).toBe(old)
    const admin = await sessions.connect()
    await admin.execute(`SET ROLE authenticated; SET request.jwt.claim.sub=${key(1)}; BEGIN; ${trash(20)}`)
    expect(() => pg.actor(post(21), 3)).toThrow(/lock/)
    await admin.execute("COMMIT")
    expect(() => pg.actor(post(21), 3)).toThrow(/row-level security/)
    expect(pg.db(`SELECT count(*) FROM ${table}`)).toBe("1")
  })

  if (lifecycle === "private") {
    const empty = `SELECT public.empty_record_trash(${key(10)})`
    it("rolls back the entire migration if the installed bulk dependency guard differs from the reviewed source", () => {
      pg.db("DROP SCHEMA records_presentation_private CASCADE")
      pg.reset(); installBulkFixture(pg.db, "private")
      pg.db(`CREATE OR REPLACE FUNCTION records_lock_private.check_empty_dependencies() RETURNS void LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Unreviewed guard'; END $$;`)
      expect(() => pg.db(migration)).toThrow(/Review the installed Empty Trash dependency guard/)
      expect(pg.db(`SELECT to_regnamespace('records_presentation_private') IS NULL,
        to_regprocedure('public.add_record_category_comment_v1(uuid,text)') IS NULL,
        NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.record_categories'::regclass AND attname='cover_preset')`)).toBe("t|t|t")
    })

    it("empties only the trashed categories' comments, preserving both active and foreign-site discussions", () => {
      pg.actor(post(20)); pg.actor(post(21)); pg.actor(post(22)); pg.actor(post(23), 5)
      pg.actor(trash(21)); pg.actor(trash(23), 5)
      expect(JSON.parse(pg.actor(empty)).affected_categories).toBe(2)
      expect(pg.db(`SELECT category_id FROM ${table} ORDER BY category_id`)).toBe([id(20), id(23)].join("\n"))
    })

    it("does not permit an unreviewed DELETE trigger or second-order cascade on category comments", () => {
      pg.actor(post(21)); pg.actor(trash(20))
      pg.db(`CREATE TABLE comment_dependent (ref uuid REFERENCES ${table} ON DELETE CASCADE);`)
      expect(() => pg.actor(empty)).toThrow(/foreign keys/)
      pg.db(`DROP TABLE comment_dependent; CREATE TRIGGER unexpected BEFORE DELETE ON ${table}
        FOR EACH ROW EXECUTE FUNCTION public.guard_record_trash_writes()`)
      expect(() => pg.actor(empty)).toThrow(/delete triggers/)
      expect(pg.db(`SELECT count(*) FROM ${table}`)).toBe("1")
    })
  }
})