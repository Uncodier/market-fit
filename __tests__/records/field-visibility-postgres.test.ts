/** @jest-environment node */
import { validateTemplateFieldUpdate, type ValidatedTemplateField } from "@/app/records/lib/template-validation"
import { migration } from "../security/isolated-postgres"
import { installBulkFixture } from "./bulk-trash-database-fixture"
import { available, id, localDatabase } from "./trash-database-fixture"

;(available ? describe : describe.skip)("record field hiding without a database migration", () => {
  const pg = localDatabase()
  beforeAll(() => pg.start())
  afterAll(() => pg.stop())

  it.each(["original", "value-aware", "multiple links"])("preserves populated values under the %s guards", guards => {
    pg.reset()
    installBulkFixture(pg.db)
    const many = guards === "multiple links"
    if (many) for (const filename of ["20261211220000_record_relation_cardinality.sql",
      "20261211221000_record_relation_uuid_identity.sql", "20261211222000_records_many_links_capability.sql"]) {
      pg.db(migration(filename))
    }
    const fields: ValidatedTemplateField[] = [
      { id: "due", name: "Due", type: "date", required: true },
      { id: "link", name: "Link", type: "relation", relationTarget: "record_category", required: true,
        ...(many && { relationCardinality: "many" }) },
    ]
    const categoryId = id(20)
    const recordId = id(30)
    const links = { Link: many ? [id(21), id(22)] : id(21) }
    const configure = (template: ValidatedTemplateField[], primaryDate: string) => pg.actor(`UPDATE public.record_categories
      SET template_fields='${JSON.stringify(template)}', primary_date_field_id=${primaryDate} WHERE id='${categoryId}'`)
    // Seed a draft first, so defining required fields does not conflict with a
    // previously published fixture row that has never stored those fields.
    pg.actor(`UPDATE records SET status='draft' WHERE id='${recordId}'`)
    configure(fields, "'due'")
    pg.actor(`UPDATE records SET data='{"Due":"2026-12-12"}', relations='${JSON.stringify(links)}', status='active' WHERE id='${recordId}'`)
    if (guards === "original") pg.db(migration("20261111032000_records_relation_admission.sql"))
    const read = () => JSON.parse(pg.actor(`SELECT jsonb_build_object('data', data, 'relations', relations, 'version', updated_at)
      FROM public.records WHERE id='${recordId}'`))
    const before = read()
    expect(() => configure([], "NULL")).toThrow(guards === "original" ? /require a data migration/ : /existing records/)

    const hidden = validateTemplateFieldUpdate(fields, [])
    if (!hidden.valid) throw new Error(hidden.error)
    configure(hidden.fields, "NULL")
    expect(read()).toEqual(before)
    expect(pg.actor(`SELECT primary_date_field_id IS NULL FROM record_categories WHERE id='${categoryId}'`)).toBe("t")
    const write = (newRecord: boolean) => pg.actor(`SELECT title FROM public.save_record_at_template(
      ${newRecord ? "NULL, NULL" : `'${recordId}', '${before.version}'`}, '${id(10)}', '${categoryId}',
      '${JSON.stringify(hidden.fields)}', '${JSON.stringify(newRecord
        ? { title: "New", data: {}, relations: {}, status: "active" }
        : { title: "Updated", relations: links, status: "published" })}')`)
    expect(write(true)).toBe("New")
    expect(write(false)).toBe("Updated")
    const restored = hidden.fields.map(field => ({ ...field, hidden: false }))
    configure(restored, "NULL")
    expect(read()).toMatchObject({ data: { Due: "2026-12-12" }, relations: links })
  }, 30000)
})