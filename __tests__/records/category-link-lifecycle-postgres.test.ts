/** @jest-environment node */
import { readFileSync } from "node:fs"
import { available, id, localDatabase } from "./trash-database-fixture"
import { installBulkFixture } from "./bulk-trash-database-fixture"

const patches = ["20261211220000_record_relation_cardinality", "20261211221000_record_relation_uuid_identity",
  "20261211222000_records_many_links_capability"]

;(available ? describe : describe.skip)("category link lifecycle with all relation migrations installed", () => {
  const pg = localDatabase()
  beforeAll(() => {
    pg.start()
    pg.reset()
    installBulkFixture(pg.db)
    for (const patch of patches) pg.db(readFileSync(`supabase/migrations/${patch}.sql`, "utf8"))
    pg.db(`UPDATE site_members SET restrict_to_assigned_only=true WHERE user_id='${id(3)}'`)
  }, 30000)
  afterAll(() => pg.stop())

  it("writes, reopens and clears two category links, then safely converts the field and writes a single link", () => {
    const category = id(20)
    const table = `public.record_categories WHERE id='${category}'`
    const row = `public.records WHERE id='${id(30)}'`
    const configure = (shape: string) => pg.actor(`UPDATE public.record_categories SET template_fields=
      '[{"id":"cat","name":"links","type":"relation","relationTarget":"record_category","relationCardinality":"${shape}"}]'
      WHERE id='${category}'`)
    const write = (links: string | string[]) => pg.actor(`SELECT relations FROM public.save_record_at_template(
      '${id(30)}',(SELECT updated_at FROM ${row}),'${id(10)}','${category}',(SELECT template_fields FROM ${table}),
      '${JSON.stringify({ relations: { links } })}'::jsonb)`)
    const read = () => JSON.parse(pg.actor(`SELECT relations FROM ${row}`))
    expect(pg.actor('SELECT public.records_many_links_ready_v1()')).toBe('t')
    configure('many')
    write([id(21), id(22)])
    expect(read()).toEqual({ links: [id(21), id(22)] })
    expect(pg.actor(`SELECT count(*) FROM ${row}`, 3)).toBe('0')
    expect(() => configure('one')).toThrow(/existing records/)
    expect(read()).toEqual({ links: [id(21), id(22)] })
    write([])
    configure('one')
    write(id(21))
    expect(read()).toEqual({ links: id(21) })
  })
})