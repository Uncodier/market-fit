import { readFileSync } from "node:fs"

const migration = readFileSync("supabase/migrations/20261211221000_record_relation_uuid_identity.sql", "utf8")
const mixed = "aBcDefab-0F01-442A-849A-ABCDef012345"
const lower = mixed.toLowerCase()
const key = "Links (a,b) -> Case"

export function registerRelationUuidCases({ db, actor, template, uuid }: {
  db: (sql: string) => string; actor: (sql: string) => string; template: (fields: unknown) => unknown; uuid: (n: number) => string
}) {
  describe.each(["one", "many"])("%s UUID identity", shape => {
    const value = (id: string) => JSON.stringify({ [key]: shape === "one" ? id : [id] })
    const history = (after: string | null = null, field = key) => `public.record_relation_history_page('${uuid(2)}','${field}', '${lower}', ${after ? `'${after}'` : 'NULL'})`
    const write = (id: number, val: string) => actor(`INSERT INTO public.records(id, site_id, category_id, relations)
      VALUES ('${uuid(id)}','${uuid(1)}','${uuid(2)}','${value(val)}')`)
    beforeEach(() => {
      template([{ name: key, id: "key", type: "relation", relationCardinality: shape }])
      db(`INSERT INTO public.leads(id, site_id) VALUES ('${lower}', '${uuid(1)}')`)
      write(10, mixed) // historical, before follow-up migration
      db(migration)
    })

    it("keeps historic storage and permissions, canonicalizes new writes, and pages by UUID identity", () => {
      const stored = (n: number) => JSON.parse(db(`SELECT relations FROM public.records WHERE id = '${uuid(n)}'`))
      expect(stored(10)).toEqual(JSON.parse(value(mixed)))
      expect(actor(`SELECT id FROM ${history()}`)).toBe(uuid(10))
      write(11, mixed.toUpperCase())
      expect(stored(11)).toEqual(JSON.parse(value(lower)))
      db(`UPDATE public.leads SET visible = false WHERE id = '${lower}'`)
      actor(`UPDATE public.records SET relations = '${value(lower)}' WHERE id = '${uuid(10)}'`)
      expect(stored(10)).toEqual(JSON.parse(value(shape === "one" ? mixed : lower)))
      expect(() => write(12, mixed)).toThrow(/not found or access denied/)
      expect(actor(`SELECT id FROM ${history()}`)).toBe(`${uuid(10)}\n${uuid(11)}`)
      expect(actor(`SELECT id FROM ${history(uuid(10))}`)).toBe(uuid(11))
    })

    it("never returns hidden sources, cross-site sources or arbitrary JSON keys", () => {
      write(11, mixed)
      db(`ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;
        CREATE POLICY test_read ON public.records FOR SELECT TO authenticated USING (id <> '${uuid(10)}');
        SET session_replication_role = replica;
        INSERT INTO public.records(id,site_id,category_id,relations) VALUES ('${uuid(12)}','${uuid(9)}','${uuid(2)}','${value(mixed)}');`)
      expect(actor(`SELECT id FROM ${history()}`)).toBe(uuid(11))
      expect(() => actor(`SELECT id FROM ${history(null, "arbitrary")}`)).toThrow(/Unknown relation field/)
      expect(() => db(`SET ROLE anon; SELECT id FROM ${history()}`)).toThrow(/permission denied/)
      db("ALTER TABLE public.record_categories ENABLE ROW LEVEL SECURITY")
      expect(() => actor(`SELECT id FROM ${history()}`)).toThrow(/access denied/)
    })

    it("bounds direct RPC pages to 200 matches and includes later IDs on the next page", () => {
      actor(`INSERT INTO public.records(id,site_id,category_id,relations)
        SELECT ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,'${uuid(1)}','${uuid(2)}','${value(mixed)}'::jsonb
        FROM generate_series(11,211) i`)
      expect(actor(`SELECT count(*) FROM ${history()}`)).toBe("200")
      expect(actor(`SELECT id FROM ${history(uuid(209))}`)).toBe(`${uuid(210)}\n${uuid(211)}`)
    })
  })
}