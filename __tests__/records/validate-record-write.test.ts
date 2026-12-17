import type { SupabaseClient } from "@supabase/supabase-js"
import { validateRecordWrite, type RecordWriteValues } from "@/app/records/lib/validate-record-write"

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const input: RecordWriteValues = { site_id: uuid(1), category_id: uuid(2), data: {}, relations: {}, status: "draft" }
const relation = (target: string) => ({ id: "link", name: "Link", type: "relation", relationTarget: target })
type Reply = { data: unknown; error?: unknown }
type MockQuery = {
  select: jest.Mock
  eq: jest.Mock
  is: jest.Mock
  or: jest.Mock
  in: jest.Mock
  limit: jest.Mock
  then: jest.Mock
  maybeSingle: jest.Mock
}
function client(fields: unknown[] | null, replies: Record<string, Reply> = {}, systemKey?: string) {
  const calls: Array<{ table: string; filters: unknown[][] }> = []
  const from = jest.fn((table: string) => {
    const filters: unknown[][] = []
    calls.push({ table, filters })
    let reply = table === "record_categories" ? { data: { id: input.category_id, template_fields: fields, system_key: systemKey } } : replies[table] ?? { data: null }
    const query: MockQuery = {
      select: jest.fn((projection: string) => {
        if (table === "record_categories" && projection === "id") reply = replies[table] ?? { data: null }
        return query
      }),
      eq: jest.fn((...args: unknown[]) => { filters.push(args); return query }),
      is: jest.fn((...args: unknown[]) => { filters.push(args); return query }),
      or: jest.fn((...args: unknown[]) => { filters.push(args); return query }),
      in: jest.fn((...args: unknown[]) => { filters.push(args); return query }),
      limit: jest.fn(() => query),
      then: jest.fn(resolve => Promise.resolve(reply).then(resolve)),
      maybeSingle: jest.fn(() => Promise.resolve(reply)),
    }
    return query
  })
  return { supabase: { from } as unknown as SupabaseClient, calls }
}

describe("record write validation", () => {
  it("validates multiselect writes against the persisted template and migration readiness", async () => {
    const tags = { id: "tags", name: "Tags", type: "select", options: ["A", "A,B"], required: true, multiple: true }
    const { supabase } = client([tags])
    const rpc = jest.fn().mockResolvedValue({ data: true, error: null })
    Object.assign(supabase, { rpc })
    const row = { ...input, data: { Tags: ["A", "A,B"] }, status: "published" }
    expect((await validateRecordWrite(supabase, row)).valid).toBe(true)
    expect((await validateRecordWrite(supabase, { ...row, data: { Tags: "A,B" } })).valid).toBe(true)
    expect((await validateRecordWrite(supabase, { ...row, data: { Tags: [] } })).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...row, data: { Tags: ["A", "B"] } })).valid).toBe(false)
    rpc.mockResolvedValue({ data: false, error: null })
    expect(await validateRecordWrite(supabase, row)).toMatchObject({ valid: false, error: expect.stringMatching(/Multiple selections are unavailable/) })
    const single = client([{ ...tags, multiple: false }]).supabase
    expect((await validateRecordWrite(single, row)).valid).toBe(false)
    const empty = { ...input, data: { Tags: [] } }
    expect((await validateRecordWrite(single, empty)).valid).toBe(false)
    expect((await validateRecordWrite(single, empty, empty)).valid).toBe(true)
    expect((await validateRecordWrite(single, { ...empty, status: "published" }, empty)).valid).toBe(false)
  })

  it("does not require hidden values or accept writes to them, even for relation arrays", async () => {
    const { supabase, calls } = client([{ ...relation("lead"), hidden: true, required: false, relationCardinality: "many" }])
    const active = { ...input, status: "active" }
    const saved = { ...active, relations: { Link: [uuid(3)] } }
    expect((await validateRecordWrite(supabase, active)).valid).toBe(true)
    expect((await validateRecordWrite(supabase, saved, saved)).valid).toBe(true)
    expect((await validateRecordWrite(supabase, saved)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...active, relations: { Link: [uuid(4)] } }, saved)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...active, relations: { Link: null } }, saved)).valid).toBe(false)
    expect(calls.every(call => call.table === "record_categories")).toBe(true)
  })

  it.each([
    ["one", []], ["many", null], ["many", ""],
  ])("retains an opposite-shape empty on %s only within its saved scope (%p)", async (cardinality, empty) => {
    const field = { ...relation("lead"), relationCardinality: cardinality, required: true }
    const saved = { ...input, relations: { Link: empty } }
    const { supabase, calls } = client([field])
    expect((await validateRecordWrite(supabase, saved, saved)).valid).toBe(true)
    expect((await validateRecordWrite(supabase, saved)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...saved, category_id: uuid(9) }, saved)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...saved, status: "active" }, saved)).valid).toBe(false)
    expect(calls.every(call => call.table === "record_categories")).toBe(true)
  })

  it("retains only the saved empty list after deletion or retyping, not undeclared nonempty lists", async () => {
    for (const fields of [[], [{ id: "link", name: "Link", type: "text" }]]) {
      const { supabase } = client(fields)
      const saved = { ...input, relations: { Link: [] } }
      expect((await validateRecordWrite(supabase, { ...input, relations: { Link: [] } }, saved)).valid).toBe(true)
      expect((await validateRecordWrite(supabase, saved)).valid).toBe(false)
      for (const bad of [[uuid(3)], [null], {}, " ", false, 0]) {
        const row = { ...input, relations: { Link: bad } }
        // An unchanged historical string remains opaque, not an empty-list exception.
        if (typeof bad !== "string") expect((await validateRecordWrite(supabase, row, row)).valid).toBe(false)
        expect((await validateRecordWrite(supabase, saved, row)).valid).toBe(false)
      }
    }
  })
  it("checks all newly linked members in one source-scoped target read; retained links need no new permission", async () => {
    const field = { ...relation("record"), relationCardinality: "many", targetCategoryId: uuid(5) }
    const previous = { ...input, relations: { Link: [uuid(10), uuid(11)] } }
    const next = { ...input, relations: { Link: [uuid(11), uuid(20), uuid(21)] } }
    const { supabase, calls } = client([field], { records: { data: [{ id: uuid(21) }, { id: uuid(20) }] } })
    expect((await validateRecordWrite(supabase, next, previous)).valid).toBe(true)
    expect(calls.filter(call => call.table === "records")).toEqual([{ table: "records", filters: expect.arrayContaining([
      ["site_id", input.site_id], ["category_id", uuid(5)], ["deleted_at", null], ["id", [uuid(20), uuid(21)]],
    ]) }])
    expect((await validateRecordWrite(supabase, next)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, next, { ...previous, category_id: uuid(6) })).valid).toBe(false)
    const reordered = { ...input, relations: { Link: [...previous.relations.Link].reverse() } }
    const noTargets = client([field])
    expect((await validateRecordWrite(noTargets.supabase, reordered, previous)).valid).toBe(true)
    expect(noTargets.calls.map(call => call.table)).toEqual(["record_categories"])
  })

  it("rejects a multi-company selection when any association is missing", async () => {
    const { supabase } = client([{ ...relation("company"), relationCardinality: "many" }], {
      companies: { data: [{ id: uuid(3) }, { id: uuid(4) }] }, deals: { data: [{ company_id: uuid(3) }] },
    })
    expect((await validateRecordWrite(supabase, { ...input, relations: { Link: [uuid(3), uuid(4)] } })).valid).toBe(false)
  })

  it("checks 100 active staff IDs as one batch and refuses a truncated result", async () => {
    const field = { ...relation("team_member"), relationCardinality: "many" }
    const ids = Array.from({ length: 100 }, (_, index) => uuid(index + 3))
    const rows = ids.map(user_id => ({ user_id }))
    const next = { ...input, relations: { Link: ids } }
    const { supabase, calls } = client([field], { site_members: { data: rows } })
    expect((await validateRecordWrite(supabase, next)).valid).toBe(true)
    expect(calls.filter(call => call.table === "site_members")).toEqual([{ table: "site_members", filters: expect.arrayContaining([
      ["user_id", ids], ["site_id", input.site_id], ["status", "active"],
      ["manually_disabled.is.null,manually_disabled.eq.false"], ["license_suspended.is.null,license_suspended.eq.false"],
    ]) }])
    const denied = client([field], { site_members: { data: rows.slice(1) } })
    expect((await validateRecordWrite(denied.supabase, next)).valid).toBe(false)
  })
  it("allows incremental drafts, but requires values upon activation", async () => {
    const { supabase } = client([{ id: "x", name: "Count", type: "number", required: true }])
    expect((await validateRecordWrite(supabase, input)).valid).toBe(true)
    expect((await validateRecordWrite(supabase, input, input)).valid).toBe(true)
    expect((await validateRecordWrite(supabase, { ...input, status: "active" })).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...input, data: { Count: "bad" } })).valid).toBe(false)
  })
  it.each([["lead", "leads"], ["supplier", "suppliers"], ["sales_order", "sale_orders"]])("checks %s using %s and source site", async (target, table) => {
    const { supabase, calls } = client([relation(target)], { [table]: { data: [{ id: uuid(3) }] } })
    expect((await validateRecordWrite(supabase, { ...input, relations: { Link: uuid(3) } })).valid).toBe(true)
    expect(calls.find(call => call.table === table)?.filters).toContainEqual(["site_id", input.site_id])
  })
  it("fails closed on invisible/missing foreign targets", async () => {
    const { supabase } = client([relation("lead")])
    expect((await validateRecordWrite(supabase, { ...input, relations: { Link: uuid(3) } })).valid).toBe(false)
  })
  it("uses the expected category for internal records", async () => {
    const { supabase, calls } = client([{ ...relation("record"), targetCategoryId: uuid(4) }], { records: { data: [{ id: uuid(3) }] } })
    expect((await validateRecordWrite(supabase, { ...input, relations: { Link: uuid(3) } })).valid).toBe(true)
    expect(calls.find(call => call.table === "records")?.filters).toContainEqual(["category_id", uuid(4)])
  })
  it("rejects new person UUIDs without querying or reinterpreting them", async () => {
    const { supabase, calls } = client([relation("person")])
    const values = { ...input, relations: { Link: uuid(3) } }
    expect((await validateRecordWrite(supabase, values)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, values, values)).valid).toBe(true)
    expect(calls.every(call => call.table === "record_categories")).toBe(true)
  })
  it("requires both readable company and a readable site-linked business row", async () => {
    const values = { ...input, relations: { Link: uuid(3) } }
    const absent = client([relation("company")], { companies: { data: [{ id: uuid(3) }] } })
    expect((await validateRecordWrite(absent.supabase, values)).valid).toBe(false)
    const linked = client([relation("company")], { companies: { data: [{ id: uuid(3) }] }, leads: { data: null, error: "permission denied" }, suppliers: { data: [{ id: uuid(5), company_id: uuid(3) }] } })
    expect((await validateRecordWrite(linked.supabase, values)).valid).toBe(true)
    expect(linked.calls.find(call => call.table === "companies")?.filters).not.toContainEqual(["site_id", input.site_id])
  })
  it("uses active enabled membership user_id rather than row id", async () => {
    const { supabase, calls } = client([relation("team_member")], { site_members: { data: [{ user_id: uuid(3) }] } })
    expect((await validateRecordWrite(supabase, { ...input, relations: { Link: uuid(3) } })).valid).toBe(true)
    expect(calls.find(call => call.table === "site_members")?.filters).toEqual(expect.arrayContaining([
      ["user_id", [uuid(3)]], ["status", "active"], ["manually_disabled.is.null,manually_disabled.eq.false"], ["license_suspended.is.null,license_suspended.eq.false"],
    ]))
  })
  it("preserves system metadata while denying forged undeclared relations", async () => {
    const { supabase } = client([], {}, "ai-feedback")
    expect((await validateRecordWrite(supabase, { ...input, data: { feedback_by: uuid(3) } })).valid).toBe(true)
    expect((await validateRecordWrite(supabase, { ...input, relations: { Forged: uuid(3) } })).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...input, relations: { Forged: [uuid(3)] } })).valid).toBe(false)
  })
  it("requires an active source category and active newly linked records", async () => {
    const { supabase, calls } = client([relation("record")], { records: { data: null } })
    expect((await validateRecordWrite(supabase, { ...input, relations: { Link: uuid(3) } })).valid).toBe(false)
    expect(calls.find(call => call.table === "record_categories")?.filters).toContainEqual(["deleted_at", null])
    expect(calls.find(call => call.table === "records")?.filters).toContainEqual(["deleted_at", null])
  })
  it("denies writes when the active category lookup hides a trashed category", async () => {
    const { supabase } = client([])
    const query = supabase.from("record_categories") as unknown as MockQuery
    jest.mocked(query.maybeSingle).mockResolvedValue({ data: null, error: null } as never)
    jest.mocked(supabase.from).mockReturnValue(query as never)
    expect(await validateRecordWrite(supabase, input, input)).toMatchObject({ valid: false,
      error: "Category not found or access denied" })
  })
  it.each(["team_member", "record", "record_category", "lead"])("preserves an unchanged historical %s without target revalidation, but rejects reassignment", async target => {
    const { supabase, calls } = client([relation(target)])
    const historical = { ...input, relations: { Link: uuid(3) } }
    expect((await validateRecordWrite(supabase, historical, historical)).valid).toBe(true)
    expect(calls.map(call => call.table)).toEqual(["record_categories"])
    expect((await validateRecordWrite(supabase, { ...historical, relations: { Link: uuid(4) } }, historical)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, historical)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...historical, site_id: uuid(5) }, historical)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...historical, category_id: uuid(5) }, historical)).valid).toBe(false)
  })
  it("only preserves undeclared data when unchanged on ordinary categories", async () => {
    const { supabase } = client([])
    const legacy = { ...input, data: { Legacy: { nested: true } } }
    expect((await validateRecordWrite(supabase, legacy)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, legacy, legacy)).valid).toBe(true)
  })
  it("treats nullable legacy columns/templates as empty without skipping required fields", async () => {
    const nullable = { ...input, data: null, relations: null }
    expect((await validateRecordWrite(client(null).supabase, nullable, nullable)).valid).toBe(true)
    expect(nullable.data).toBeNull()
    expect(nullable.relations).toBeNull()
    const required = client([{ id: "x", name: "Count", type: "number", required: true }])
    expect((await validateRecordWrite(required.supabase, { ...nullable, status: "active" }, nullable)).valid).toBe(false)
    for (const value of [[], false, 0, "", undefined]) {
      expect((await validateRecordWrite(client([]).supabase, { ...input, data: value })).valid).toBe(false)
      expect((await validateRecordWrite(client([]).supabase, { ...input, relations: value })).valid).toBe(false)
    }
  })
  it("preserves opaque legacy relations only in the original site/category", async () => {
    const values = { ...input, relations: { Historical: "opaque legacy link" } }
    const { supabase } = client([])
    expect((await validateRecordWrite(supabase, values, values)).valid).toBe(true)
    expect((await validateRecordWrite(supabase, { ...values, category_id: uuid(4) }, values)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...values, site_id: uuid(4) }, values)).valid).toBe(false)
    expect((await validateRecordWrite(supabase, { ...values, relations: { Historical: null } }, values)).valid).toBe(true)
  })
})