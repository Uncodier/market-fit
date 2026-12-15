import { readRelationHistory } from "@/app/records/lib/relation-history"
import { canonicalRelationWrites, relationValueIds } from "@/app/records/lib/relation-values"
import { fieldPreviewKey } from "@/app/records/lib/entity-preview-request"
import { matchesRecordListFilter } from "@/app/records/lib/list-filter"

const mixed = "ABCdef01-aBcD-4F01-8340-012345abCDef"
const id = mixed.toLowerCase()
const one = { name: "One", type: "relation" }
const many = { name: "Many", type: "relation", relationCardinality: "many" as const }

it("canonicalizes new assignments, not retained scalar authorization or opaque keys", () => {
  const values = { One: mixed, Many: [mixed], opaque: mixed }
  expect(canonicalRelationWrites([one, many], values)).toEqual({ One: id, Many: [id], opaque: mixed })
  expect(canonicalRelationWrites([one, many], { ...values, One: id }, values)).toEqual(values)
  expect(relationValueIds(many, [mixed, id, "DifferentCase"])).toEqual([id, "DifferentCase"])
  expect(fieldPreviewKey({ ...one, relationTarget: "record", targetCategoryId: mixed }, mixed)).toBe(`record:${id}:${id}`)
  const record = { category_id: "cat", category: { template_fields: [many] }, title: "", created_at: "", relations: { Many: [id] } }
  expect(matchesRecordListFilter(record, { categoryId: "all", search: "", dateRange: null,
    relation: { fieldName: many.name, targetId: mixed } })).toBe(true)
})

function historyRpc(results: object[]) {
  const order = jest.fn().mockImplementation(() => Promise.resolve(results.shift()))
  const rpc = jest.fn(() => ({ order }))
  return { rpc, order }
}

it("reads all history pages with a stable ID cursor, then restores chronological order", async () => {
  const first = { id: "first", created_at: "2026-10-12" }
  const second = { id: "second", created_at: "2026-10-01" }
  const api = historyRpc([{ data: [first] }, { data: [second] }, { data: [] }])
  expect(await readRelationHistory(api as never, "category", one.name, mixed)).toEqual([second, first])
  expect(api.rpc).toHaveBeenNthCalledWith(2, "record_relation_history_page", { p_category_id: "category",
    p_target_id: id, p_field: one.name, p_after_id: "first" })
})

it("never retries authorization errors or treats an oversized result as complete", async () => {
  const error = { code: "42501", message: "permission denied" }
  const from = jest.fn()
  await expect(readRelationHistory({ ...historyRpc([{ error }]), from } as never, "cat", "f", mixed)).rejects.toEqual(error)
  expect(from).not.toHaveBeenCalled()
  const api = historyRpc(Array.from({ length: 6 }, () => ({ data: Array(200).fill({ id }) })))
  await expect(readRelationHistory(api as never, "cat", "f", mixed)).rejects.toThrow(/1,000/)
})

it("uses only caller-readable same-site scalar history when the RPC is not installed", async () => {
  const rows = [{ id: "match", relations: { One: mixed } }, { id: "array", relations: { One: [id] } }]
  const pages = [rows, []]
  const q = { select: jest.fn().mockReturnThis(), order: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    is: jest.fn().mockReturnThis(), gt: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: { site_id: "site", template_fields: [one, many] } }),
    then: (resolve: (value: object) => void) => resolve({ data: pages.shift() }) }
  const client = () => ({ ...historyRpc([{ error: { code: "PGRST202" } }]), from: jest.fn(() => q) }) as never
  expect(await readRelationHistory(client(), "cat", "One", id)).toEqual([rows[0]])
  expect(q.eq).toHaveBeenCalledWith("site_id", "site")
  expect(q.eq).toHaveBeenCalledWith("category_id", "cat")
  expect(q.is).toHaveBeenCalledWith("deleted_at", null)
  expect(q.gt).toHaveBeenCalledWith("id", "array")
  await expect(readRelationHistory(client(), "cat", "Many", id)).rejects.toThrow(/migration required/)
  await expect(readRelationHistory(client(), "cat", "Other", id)).rejects.toThrow(/Unknown relation/)
})