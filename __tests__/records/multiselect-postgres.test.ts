/** @jest-environment node */
import { migration } from "../security/isolated-postgres"
import { installBulkFixture } from "./bulk-trash-database-fixture"
import { recordsSessions } from "./records-lock-postgres-sessions"
import { available, id, localDatabase } from "./trash-database-fixture"

const prerequisites = ["20261211220000_record_relation_cardinality.sql", "20261211221000_record_relation_uuid_identity.sql",
  "20261211222000_records_many_links_capability.sql"].map(migration)
const patch = migration("20261217010000_records_multiselect.sql")
const probe = "SELECT public.records_multiselect_ready_v1()"
const linksProbe = "SELECT public.records_many_links_ready_v1()"
const json = (value: unknown) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`
const site = `'${id(10)}'`, category = `'${id(20)}'`, row = `WHERE id='${id(30)}'`
const stage = { id: "f1", name: "stage", type: "select", options: ["Ready", "ready", "It's, done", "Unused"] }
const multi = { ...stage, multiple: true }
const configure = (...fields: object[]) => `UPDATE public.record_categories SET template_fields=${json(fields)} WHERE id=${category}`
const write = (value: unknown) => `UPDATE public.records SET data=${json({ stage: value })} ${row}`
const insert = (value: unknown, status = "active") => `INSERT INTO public.records(site_id,category_id,title,data,status)
  VALUES (${site},${category},'New',${json({ stage: value })},'${status}')`

;(available ? describe : describe.skip)("Records multiselect on disposable PostgreSQL", () => {
  const pg = localDatabase()
  const rowVersion = () => pg.db(`SELECT to_jsonb(r) FROM public.records r ${row}`)
  const install = () => pg.db(patch)
  beforeAll(() => pg.start(), 30000)
  afterAll(() => pg.stop())
  beforeEach(() => {
    pg.reset()
    // Do not install the blocked November concurrency candidate as a prerequisite.
    installBulkFixture(pg.db, "original")
    prerequisites.forEach(pg.db)
  }, 30000)

  it("enables a populated scalar in place, preserves option identities/order, and protects used options", () => {
    pg.actor(configure(stage))
    pg.actor(write("It's, done"))
    const original = rowVersion()
    install()
    pg.actor(configure(multi))
    expect(rowVersion()).toBe(original)
    expect(() => pg.actor(configure({ ...multi, options: ["Ready"] }))).toThrow(/existing records/)
    pg.actor(configure(stage)) // configured scalar is safe even when disabling
    expect(rowVersion()).toBe(original)
    pg.actor(configure(multi))

    const selected = ["ready", "It's, done", "Ready"]
    const save = (template: object[], value: unknown) => pg.actor(`SELECT data FROM public.save_record_at_template(
      '${id(30)}', (SELECT updated_at FROM records ${row}), ${site}, ${category}, ${json(template)}, ${json({ data: { stage: value } })})`)
    expect(() => save([stage], selected)).toThrow(/template changed/)
    expect(JSON.parse(save([multi], selected))).toEqual({ stage: selected })
    const populated = rowVersion()
    pg.actor(configure({ ...multi, options: selected, required: true })) // unused removal and required OK
    expect(() => pg.actor(configure({ ...multi, options: ["ready", "Ready"] }))).toThrow(/existing records/)
    expect(() => pg.actor(configure({ ...stage, multiple: false }))).toThrow(/existing records/)
    expect(() => pg.actor(configure({ ...stage, type: "text" }))).toThrow(/existing records/)
    expect(() => pg.actor(configure())).toThrow(/existing records/)
    expect(rowVersion()).toBe(populated)
    pg.actor(write(["Ready"])) // no automatic unwrap of singleton lists, either
    expect(() => pg.actor(configure(stage))).toThrow(/existing records/)
  })

  it("validates direct inserts, updates, moves and required status transitions without coercion", () => {
    install()
    pg.actor(configure(multi))
    pg.actor(insert("Ready"))
    pg.actor(insert([]))
    pg.actor(insert(undefined))
    for (const invalid of [["Ready", "Ready"], ["Unknown"], [1], [{}], [["Ready"]], [null], 1, {}, "unknown"]) {
      expect(() => pg.actor(insert(invalid, "draft"))).toThrow(/Invalid or missing select value/)
      expect(() => pg.actor(write(invalid))).toThrow(/Invalid or missing select value/)
    }
    expect(() => pg.actor(`UPDATE records SET data='["Ready"]' ${row}`)).toThrow(/data must be an object/)
    expect(() => pg.actor(configure({ ...multi, required: true }))).toThrow(/existing records/)
    pg.actor(`UPDATE records SET status='draft' WHERE category_id=${category}`)
    pg.actor(configure({ ...multi, required: true }))
    for (const empty of [undefined, null, "", []]) {
      pg.actor(write(empty))
      expect(() => pg.actor(`UPDATE records SET status='active' ${row}`)).toThrow(/Invalid or missing select value/)
    }
    pg.actor(write(["Ready"]))
    pg.actor(`UPDATE records SET status='active' ${row}`)
    pg.actor(configure(stage).replace(`WHERE id=${category}`, `WHERE id='${id(21)}'`))
    expect(() => pg.actor(`UPDATE records SET category_id='${id(21)}' ${row}`)).toThrow(/Single select/)
  })

  it("keeps [] on downgrade only as an unchanged same-category empty value", () => {
    install()
    pg.actor(configure(multi))
    pg.actor(write([]))
    const empty = rowVersion()
    pg.actor(configure({ ...stage, multiple: false }))
    expect(rowVersion()).toBe(empty)
    pg.actor(`UPDATE records SET data=data || '{"other":"legacy"}'::jsonb ${row}`)
    for (const invalid of [[], ["Ready"]]) expect(() => pg.actor(insert(invalid))).toThrow(/Single select/)
    pg.actor(write("Ready"))
    expect(() => pg.actor(write([]))).toThrow(/Single select/)
    // Unrelated data was never subject to global scalar admission.
    pg.actor(`UPDATE records SET data='{"unrelated":[1,2]}' ${row}`)
  })

  it("validates field metadata and checks trash behind the existing authorization boundary", () => {
    install()
    for (const field of [{ ...multi, multiple: "true" }, { ...multi, multiple: null }, { ...multi, type: "text", multiple: false }]) {
      expect(() => pg.actor(configure(field))).toThrow(/Multiple must be a boolean on a select field/)
    }
    pg.actor(configure(stage))
    // Legacy/direct DB scalars may predate option validation. Reject enabling if incompatible.
    pg.actor(write("Not configured"))
    expect(() => pg.actor(configure(multi))).toThrow(/existing records/)
    pg.actor(write("ready"))
    pg.actor(configure(multi))
    pg.actor(write(["Ready"]))
    pg.actor(`SELECT public.trash_record('${id(30)}')`)
    expect(pg.actor(`SELECT count(*) FROM public.records ${row}`)).toBe("0")
    const trashed = rowVersion()
    // Presentation/option expansion must not require probing hidden records.
    pg.actor(configure({ ...multi, label: "New label", options: [...multi.options, "Later"] }), 3)
    for (const actor of [3, 6]) expect(() => pg.actor(configure(stage), actor)).toThrow(/Only unrestricted/)
    expect(() => pg.actor(configure(stage))).toThrow(/existing records/)
    expect(rowVersion()).toBe(trashed)
  })

  it("requires the reviewed stack; preserves many-link readiness, authorization and fail-closed drift checks", () => {
    expect(pg.actor(linksProbe)).toBe("t")
    expect(() => pg.actor(probe)).toThrow(/does not exist/)
    pg.db("ALTER TABLE records DISABLE TRIGGER records_relation_admission")
    expect(() => install()).toThrow(/complete Records writer contract/)
    expect(() => pg.actor(probe)).toThrow(/does not exist/)
    pg.db("ALTER TABLE records ENABLE TRIGGER records_relation_admission")
    install()
    expect(pg.actor(probe)).toBe("t")
    expect(pg.actor(linksProbe)).toBe("t")
    expect(() => pg.actor(probe, 1, "anon")).toThrow(/permission denied/)
    const many = { id: "r1", name: "links", type: "relation", relationTarget: "record_category", relationCardinality: "many" }
    pg.actor(configure(multi, many))
    pg.actor(`UPDATE records SET data='{"stage":["ready"]}',relations=${json({ links: [id(21), id(22)] })} ${row}`)
    expect(() => pg.actor(configure(multi, { ...many, relationCardinality: "one" }))).toThrow(/existing records/)
    pg.db("ALTER TABLE records DISABLE TRIGGER records_select_admission")
    expect(pg.actor(probe)).toBe("f")
    expect(pg.actor(linksProbe)).toBe("t") // independent feature still available
    pg.db("ALTER TABLE records ENABLE TRIGGER records_select_admission; ALTER TABLE records DISABLE TRIGGER record_trash_write_guard")
    expect(pg.actor(probe)).toBe("f")
    expect(pg.actor(linksProbe)).toBe("f")
    expect(() => pg.actor(configure(multi, many))).toThrow(/Multiple links are unavailable/)
    pg.db("ALTER TABLE records ENABLE TRIGGER record_trash_write_guard; ALTER FUNCTION public.record_select_value_valid_v1(jsonb,jsonb,boolean) STRICT")
    expect(pg.actor(probe)).toBe("f")
  })

  it("does not admit a stale direct array write racing with a downgrade", async () => {
    install()
    pg.actor(configure(multi))
    const sessions = recordsSessions(pg.db("SHOW unix_socket_directories"))
    try {
      const editor = await sessions.connect(), writer = await sessions.connect()
      const actor = `SET ROLE authenticated; SET request.jwt.claim.sub='${id(1)}'`
      await editor.execute(`${actor}; BEGIN; ${configure(stage)}`)
      const denied = expect(writer.execute(`${actor}; ${write(["ready"])}`)).rejects.toThrow(/Single select/)
      await sessions.waitingOnAdvisory(writer.pid, editor.pid)
      await editor.execute("COMMIT")
      await denied
      expect(() => pg.actor(`BEGIN ISOLATION LEVEL REPEATABLE READ; ${write(["ready"])}`)).toThrow(/requires READ COMMITTED/)
    } finally { await sessions.cleanUp() }
  })
})