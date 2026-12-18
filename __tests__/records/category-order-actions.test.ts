/** @jest-environment node */
import { createClient } from "@/lib/supabase/server"
import { saveRecordCategoryOrder, saveRecordCategoryParent } from "@/app/records/category-order-actions"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))

const uuid = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`
const [site, parent, a, b, c] = [1, 2, 3, 4, 5].map(uuid)
const before = [a, b, c], after = [b, a, c]
const rpc = jest.fn(), from = jest.fn(), getUser = jest.fn()
const save = () => saveRecordCategoryOrder(site, parent, before, after)
const receipts = [b, a].map((id, sidebar_position) => ({ id, sidebar_position,
  previous_updated_at: "2026-11-10T00:00:00.000001+00:00", updated_at: "2026-11-10T00:00:00.000002+00:00" }))

beforeEach(() => {
  jest.resetAllMocks()
  getUser.mockResolvedValue({ data: { user: { id: uuid(999) } }, error: null })
  rpc.mockResolvedValue({ data: receipts, error: null })
  jest.mocked(createClient).mockResolvedValue({ rpc, from, auth: { getUser } } as never)
})
afterEach(() => expect(from).not.toHaveBeenCalled())

it.each([parent, null])("authenticates and sends one scoped, canonical sibling CAS for parent %s", async target => {
  expect(await saveRecordCategoryOrder(site.toUpperCase(), target, before.map(s => s.toUpperCase()), after))
    .toEqual({ positions: receipts })
  expect(getUser).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledWith("reorder_record_categories_v1", {
    p_site_id: site, p_parent_id: target, p_expected_ids: before, p_ordered_ids: after,
  })
})

it("passes a bounded no-op to the database for stale checking", async () => {
  const group = Array.from({ length: 1000 }, (_, i) => uuid(100 + i))
  rpc.mockResolvedValue({ data: [], error: null })
  const result = await saveRecordCategoryOrder(site, null, group, group)
  expect(result.error).toBeUndefined()
  expect(result.conflict).toBeUndefined()
  expect(result.positions ?? []).toEqual([])
  expect(rpc).toHaveBeenCalledTimes(1)
})

it.each<[string, string, string | null, string[], string[]]>([
  ["malformed site", "bad", null, before, after], ["malformed parent", site, "", before, after],
  ["malformed category", site, null, [a, "bad"], ["bad", a]], ["mixed type", site, null, {} as never, after],
  ["self-parent", site, a, before, after], ["empty", site, null, [], []], ["singleton", site, null, [a], [a]],
  ["duplicate baseline", site, null, [a, a.toUpperCase(), c], after], ["duplicate request", site, null, before, [b, b, c]],
  ["unequal length", site, null, before, [b, a]], ["different set", site, null, before, [c, b, uuid(6)]],
  ["over limit", site, null, Array.from({ length: 1001 }, (_, i) => uuid(i)), Array.from({ length: 1001 }, (_, i) => uuid(1000 - i))],
])("rejects %s without calling Supabase", async (_name, s, p, expected, ordered) => {
  expect(await saveRecordCategoryOrder(s, p, expected, ordered)).toHaveProperty("error", expect.any(String))
  expect(createClient).not.toHaveBeenCalled()
})

it.each([
  { data: { user: null }, error: null }, { data: { user: { is_anonymous: true } }, error: null },
  { data: { user: { id: a } }, error: { message: "session expired" } },
])("denies missing, anonymous or unverified identity before the RPC", async response => {
  getUser.mockResolvedValue(response)
  expect(await save()).toHaveProperty("error", expect.any(String))
  expect(rpc).not.toHaveBeenCalled()
})

it.each(["40001", "40P01"])("reports concurrency conflict %s without replaying", async code => {
  rpc.mockResolvedValue({ data: null, error: { code, message: "internal" } })
  expect(await save()).toEqual({ error: expect.not.stringContaining("internal"), conflict: true })
  expect(rpc).toHaveBeenCalledTimes(1)
})

it.each(["42501", "PGRST202"])("fails closed on denial or missing migration (%s)", async code => {
  rpc.mockResolvedValue({ data: null, error: { code, message: "internal" } })
  expect(await save()).toEqual({ error: expect.not.stringContaining("internal") })
  expect(rpc).toHaveBeenCalledTimes(1)
})

it("does not retry ambiguous transport failures", async () => {
  rpc.mockRejectedValue(new Error("internal"))
  expect(await save()).toEqual({ error: expect.not.stringContaining("internal") })
  expect(rpc).toHaveBeenCalledTimes(1)
})

it.each([
  { label: "missing", response: null }, { label: "wrong type", response: false },
  { label: "no changes for an actual drop", response: [] },
  { label: "duplicate ID", response: [receipts[0], receipts[0]] },
  { label: "foreign ID", response: [{ ...receipts[0], id: parent }] },
  { label: "wrong ordinal", response: [{ ...receipts[0], sidebar_position: 1 }] },
  { label: "missing version", response: [{ ...receipts[0], updated_at: null }] },
  { label: "malformed version", response: [{ ...receipts[0], previous_updated_at: "invalid" }] },
])("does not publish unreliable position/version receipts: $label", async ({ response }) => {
  rpc.mockResolvedValue({ data: response, error: null })
  expect(await save()).toEqual({ error: expect.any(String) })
})

describe("category parent", () => {
  const oldVersion = receipts[0].previous_updated_at, parentVersion = receipts[0].updated_at
  const reparent = () => saveRecordCategoryParent(site, a, parent, oldVersion, parentVersion)

  it("passes just the scoped identities and both gesture versions, and verifies the returned ID", async () => {
    rpc.mockResolvedValue({ data: a, error: null })
    expect(await saveRecordCategoryParent(site.toUpperCase(), a.toUpperCase(), parent, oldVersion, parentVersion)).toEqual({})
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith("reparent_record_category_v1", {
      p_site_id: site, p_category_id: a, p_parent_id: parent, p_category_version: oldVersion, p_parent_version: parentVersion,
    })
    rpc.mockResolvedValue({ data: parent, error: null })
    expect(await reparent()).toHaveProperty("error")
  })

  it.each([
    ["foreign shape", a, parent, oldVersion, parentVersion], [site, a, "", oldVersion, parentVersion],
    [site, a, a.toUpperCase(), oldVersion, parentVersion], [site, a, parent, "bad", parentVersion],
    [site, a, parent, oldVersion, "bad"],
  ])("rejects malformed IDs, self and missing version baselines: %s, %s, %s", async (s,c,p,v,pv) => {
    expect(await saveRecordCategoryParent(s,c,p,v,pv)).toHaveProperty("error")
    expect(createClient).not.toHaveBeenCalled()
  })

  it.each([null, { is_anonymous: true }])("requires a verified non-anonymous user", async user => {
    getUser.mockResolvedValue({ data: { user }, error: null })
    expect(await reparent()).toHaveProperty("error")
    expect(rpc).not.toHaveBeenCalled()
  })

  it.each(["40001", "40P01", "42501", "23514", "22023", "PGRST202", "unknown"])("does not leak or replay %s", async code => {
    rpc.mockResolvedValue({ data: null, error: { code, message: "internal" } })
    expect(await reparent()).toEqual({ error: expect.not.stringContaining("internal"),
      ...(["40001", "40P01", "23514"].includes(code) && { conflict: true }) })
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it("does not retry an ambiguous move", async () => {
    rpc.mockRejectedValue(new Error("internal"))
    expect(await reparent()).toEqual({ error: expect.not.stringContaining("internal") })
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})