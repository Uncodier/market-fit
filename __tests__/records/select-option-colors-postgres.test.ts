/** @jest-environment node */
import { isolatedPostgres, migration, postgresAvailable } from "../security/isolated-postgres"

// Exercise just the installed trigger definitions on synthetic tables. No migration
// is applied, and no workspace URL, credentials or existing database is used.
;(postgresAvailable ? describe : describe.skip)("select color metadata under the Records template guards", () => {
  const pg = isolatedPostgres()
  beforeAll(() => {
    pg.start()
    pg.db(`CREATE TABLE record_categories (id int PRIMARY KEY, site_id int, template_fields jsonb);
      CREATE TABLE records (category_id int, data jsonb);
      GRANT SELECT, INSERT, UPDATE ON record_categories TO authenticated;
      GRANT SELECT ON records TO authenticated;`)
  })
  afterAll(pg.stop)

  it.each(["20261111032000_records_relation_admission.sql", "20261124010000_records_field_value_compatibility.sql",
    "20261211220000_record_relation_cardinality.sql"])("round-trips a color-only edit on a populated select: %s", file => {
    const sql = migration(file)
    const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.preserve_populated_record_field_contracts()")
    if (start < 0) throw new Error(`Missing category guard in ${file}`)
    const end = sql.indexOf("$$;", start)
    pg.db(`${sql.slice(start, end + 3)}
      TRUNCATE TABLE record_categories, records;
      CREATE OR REPLACE TRIGGER record_category_field_contracts BEFORE INSERT OR UPDATE OF template_fields ON record_categories
      FOR EACH ROW EXECUTE FUNCTION public.preserve_populated_record_field_contracts();`)
    const field = { id: "stage", name: "Stage", type: "select", options: ["In, progress", "__proto__"] }
    const painted = { ...field, optionColors: [{ value: "__proto__", color: "#0b1425" }] }
    pg.call(`INSERT INTO record_categories VALUES (1, 1, '${JSON.stringify([field])}')`)
    pg.db(`INSERT INTO records VALUES (1, '{"Stage":"__proto__"}')`)
    expect(JSON.parse(pg.call(`UPDATE record_categories SET template_fields='${JSON.stringify([painted])}' RETURNING template_fields`)))
      .toEqual([painted])
    expect(pg.call(`SELECT data->>'Stage' FROM records`)).toBe("__proto__")
    // Nested color objects must never replace the strings used by the SQL guard.
    expect(() => pg.call(`UPDATE record_categories SET template_fields='${JSON.stringify([{ ...field, options: painted.optionColors }])}'`))
      .toThrow(/Invalid select options/)
  })
})