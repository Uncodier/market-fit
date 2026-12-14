/** @jest-environment node */
import { readFileSync } from "node:fs"
import { available, id, localDatabase } from "./trash-database-fixture"
import { installBulkFixture } from "./bulk-trash-database-fixture"

const sql = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, "utf8")
const probe = "SELECT public.records_many_links_ready_v1()"
const manyTemplate = `UPDATE public.record_categories SET template_fields =
  '[{"id":"link","name":"Link","type":"relation","relationTarget":"record_category","relationCardinality":"many"}]' WHERE id = '${id(20)}'`

;(available ? describe : describe.skip)("many-link authoring rollout on disposable PostgreSQL", () => {
  const pg = localDatabase()
  beforeAll(() => { pg.start(); pg.reset(); installBulkFixture(pg.db) }, 30000)
  afterAll(() => pg.stop())

  it("requires the complete writer contract, rejects drift, and does not block single links", () => {
    expect(() => pg.actor(probe)).toThrow(/does not exist/)
    // Simulate a partial/manual rollout: names and older functions already exist.
    pg.db(sql("20261211222000_records_many_links_capability"))
    expect(pg.actor(probe)).toBe("f")
    expect(() => pg.actor(manyTemplate)).toThrow(/Multiple links are unavailable/)
    pg.db(sql("20261211220000_record_relation_cardinality"))
    expect(pg.actor(probe)).toBe("f")
    pg.db(sql("20261211221000_record_relation_uuid_identity"))
    expect(pg.actor(probe)).toBe("t")
    expect(() => pg.actor(probe, 1, "anon")).toThrow(/permission denied/)
    pg.actor(manyTemplate)
    // Field deletion passes a SQL NULL next-field argument. STRICT would
    // bypass the PL/pgSQL conflict checks without changing the body's hash.
    const conflictFunction = "public.record_field_edit_conflicts(jsonb,jsonb,jsonb,jsonb,boolean)"
    pg.db(`ALTER FUNCTION ${conflictFunction} STRICT`)
    expect(pg.actor(probe)).toBe("f")
    pg.db(`ALTER FUNCTION ${conflictFunction} CALLED ON NULL INPUT`)
    for (const [table, trigger] of [["records", "records_relation_admission"], ["records", "records_relation_canonicalize"],
      ["record_categories", "record_category_field_contracts"], ["records", "record_trash_write_guard"]]) {
      pg.db(`ALTER TABLE public.${table} DISABLE TRIGGER ${trigger}`)
      expect(pg.actor(probe)).toBe("f")
      expect(() => pg.actor(manyTemplate)).toThrow(/Multiple links are unavailable/)
      pg.db(`ALTER TABLE public.${table} ENABLE TRIGGER ${trigger}`)
    }
    pg.db(sql("20261124010000_records_field_value_compatibility")) // same signatures, pre-cardinality bodies
    expect(pg.actor(probe)).toBe("f")
    expect(() => pg.actor(manyTemplate)).toThrow(/Multiple links are unavailable/)
    pg.actor(manyTemplate.replace('"many"', '"one"'))
  })
})