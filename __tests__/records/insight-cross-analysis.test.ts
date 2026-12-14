/** @jest-environment node */
import { analyzeInsightGroups } from "@/app/records/[id]/components/insight-cross-analysis"
import { insightRecord, relationField } from "./insights-test-fixtures"

const customers = { ...relationField, relationCardinality: "many" as const }
const projects = { ...customers, id: "projects", name: "Projects" }
const amount = { id: "amount", name: "Amount", type: "number" }

it("preserves selected order, canonical membership, missing measurements and mode tie-breaking", () => {
  const uuid = "abcdef00-0000-0000-0000-000000000000"
  const a = insightRecord({ relations: { Customer: [uuid.toUpperCase(), uuid, "Key"], Projects: ["10"] }, data: { Amount: "8" } })
  const b = insightRecord({ relations: { Customer: [uuid, "Key"], Projects: ["2"] }, data: null! })
  const wrongShape = insightRecord({ relations: { Customer: uuid }, data: { Amount: "2" } })
  const { crosses, relationGroups } = analyzeInsightGroups([a, b, wrongShape, insightRecord({ relations: null! })],
    [customers, projects], [amount], {}, { Customer: ["Key", uuid.toUpperCase(), uuid, "key"], Projects: null })

  expect(relationGroups.map(({ value, records }) => [value, records])).toEqual([["Key", [a, b]], [uuid, [a, b]], ["key", []]])
  expect(crosses).toEqual(["Key", uuid].flatMap(catVal => [
    { catName: "Customer", catVal, isRelation: true, type: "cat_vs_num", numName: "Amount", count: 2,
      subsetAvg: 8, overallAvg: 5, diff: 60 },
    { catName: "Customer", catVal, isRelation: true, type: "cat_vs_cat", otherCatName: "Projects", otherCatVal: "2",
      isOtherRelation: true, count: 1, totalSubset: 2, percentage: 50 },
  ]))
})

it.each([1, 20, 100])("reads each historical field once even with %i co-occurring links", links => {
  const ids = Array.from({ length: links }, (_, i) => `link-${i}`)
  const readLinks = jest.fn(() => ids)
  const readAmount = jest.fn(() => 12)
  const history = Array.from({ length: 50 }, (_, i) => insightRecord({ id: `row-${i}`,
    relations: { get Customer() { return readLinks() }, get Projects() { return readLinks() } },
    data: { get Amount() { return readAmount() } },
  }))
  const { crosses, relationGroups } = analyzeInsightGroups(history, [customers, projects], [amount], {}, { Customer: ids, Projects: ids })
  expect(relationGroups).toHaveLength(2 * links)
  expect(crosses.filter(c => c.type === "cat_vs_num")).toHaveLength(2 * links)
  expect(readLinks).toHaveBeenCalledTimes(2 * history.length)
  expect(readAmount).toHaveBeenCalledTimes(history.length)
  expect(relationGroups[0].records).toBe(relationGroups[links - 1].records)
})