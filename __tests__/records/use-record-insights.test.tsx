import { renderHook, waitFor } from "@testing-library/react"
import { getHistoricalRelatedRecords, getRecords, resolveRelationsForSidebar } from "@/app/records/actions"
import { useRecordInsights } from "@/app/records/[id]/components/use-record-insights"
import { buildRecordOutput } from "@/app/records/[id]/record-output-document"
import { insightRecord, relationField } from "./insights-test-fixtures"

jest.mock("@/app/records/actions", () => ({
  getHistoricalRelatedRecords: jest.fn(),
  getRecords: jest.fn(),
  resolveRelationsForSidebar: jest.fn(),
}))

const fields = [
  { id: "amount", name: "Amount", type: "number" },
  { id: "status", name: "Status", type: "select" },
  relationField,
]

describe("record insight calculations", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers().setSystemTime(new Date("2026-01-05T12:00:00Z"))
    jest.mocked(getRecords).mockResolvedValue({ records: [], error: null })
    jest.mocked(getHistoricalRelatedRecords).mockResolvedValue({ records: [], error: null })
    jest.mocked(resolveRelationsForSidebar).mockResolvedValue({ "lead:customer-1": "Example Customer" })
  })

  afterEach(() => jest.useRealTimers())

  it("counts multi-select options individually, including legacy scalar choices and comma-containing labels", async () => {
    const tags = { id: "tags", name: "Tags", type: "select", multiple: true, options: ["A,B", "__proto__"] }
    const record = insightRecord({ data: { Tags: ["A,B", "__proto__"], Amount: 4 } })
    const older = insightRecord({ id: "older", data: { Tags: "__proto__", Amount: 2 } })
    jest.mocked(getRecords).mockResolvedValue({ records: [record, older], error: null })
    const props = { fields: [fields[0], tags], record, formData: record.data }
    const { result } = renderHook(() => useRecordInsights(props))
    await waitFor(() => expect(result.current.macroAnalysis?.categoricalStats).toEqual([
      { name: "Tags", type: "select", modeId: "__proto__", count: 3 },
    ]))
    expect(result.current.metaAnalysis?.categoricalStats).toEqual([{ name: "Tags", mode: "__proto__", count: 2 }])
    expect(result.current.dynamicCrosses).toContainEqual(expect.objectContaining({ catVal: "__proto__", count: 2, subsetAvg: 3 }))
    expect(buildRecordOutput({ ...props, relationsData: {}, title: "Summary", description: "", status: "draft" }, result.current, false).fields)
      .toContainEqual({ label: "Tags", value: "A,B\n__proto__" })
  })

  it("counts each linked subject separately and exports scoped labels in field order", async () => {
    const links = { ...relationField, relationCardinality: "many" as const, relationTarget: "record_category" }
    const record = insightRecord({ relations: { Customer: ["b", "a"] }, data: { Amount: 6 } })
    const props = { fields: [links, fields[0]], record, formData: record.data, relationsData: record.relations }
    jest.mocked(getRecords).mockResolvedValue({ error: null, records: [record,
      insightRecord({ id: "other", relations: { Customer: ["a"] }, data: { Amount: 2 } })] })
    jest.mocked(resolveRelationsForSidebar).mockResolvedValue({ "record_category:a": "Tasks", "record_category:b": "Projects" })
    const { result } = renderHook(() => useRecordInsights(props))
    await waitFor(() => expect(result.current.macroRelationLabels["record_category:a"]).toBe("Tasks"))
    expect(result.current.macroAnalysis?.categoricalStats).toEqual([{ name: "Customer", type: "relation", modeId: "a", count: 2 }])
    expect(result.current.dynamicCrosses).toContainEqual(expect.objectContaining({ catVal: "a", count: 2, subsetAvg: 4 }))
    expect(buildRecordOutput({ ...props, title: "Results", status: "draft", description: "" }, result.current, false).fields)
      .toContainEqual({ label: "Customer", value: "Projects\nTasks" })
  })

  it("keeps empty insights empty and skips history requests without a saved record", () => {
    const props = { fields: [], formData: {} }
    const { result } = renderHook(() => useRecordInsights(props))
    expect(result.current).toMatchObject({
      hasDescription: false,
      chartData: [],
      numericData: [],
      metaAnalysis: null,
      macroAnalysis: null,
      dynamicCrosses: [],
      activeRelations: [],
    })
    expect(getRecords).not.toHaveBeenCalled()
    expect(getHistoricalRelatedRecords).not.toHaveBeenCalled()
    expect(resolveRelationsForSidebar).not.toHaveBeenCalled()
  })

  it("keeps saved values and original dates in history while showing unsaved current values separately", async () => {
    const history = [
      insightRecord({ id: "older", created_at: "2026-01-01T12:00:00Z", data: { Amount: 10, Status: "Won" } }),
      insightRecord({ data: { Amount: 20, Status: "Won" } }),
    ]
    jest.mocked(getHistoricalRelatedRecords).mockResolvedValue({ records: history, error: null })
    jest.mocked(getRecords).mockResolvedValue({
      records: [...history, insightRecord({ id: "other", data: { Amount: 90, Status: "Lost" } })],
      error: null,
    })
    const props = {
      fields,
      formData: { Amount: 30, Status: "Won" },
      record: insightRecord({ data: { Amount: 20, Status: "Won" }, relations: { Customer: "customer-1" } }),
      relationsData: { Customer: "customer-1" },
    }
    const { result, rerender } = renderHook(currentProps => useRecordInsights(currentProps), { initialProps: props })

    await waitFor(() => expect(result.current.primaryRelationLabel).toBe("Example Customer"))
    expect(getHistoricalRelatedRecords).toHaveBeenCalledWith("category-1", "Customer", "customer-1")
    expect(getRecords).toHaveBeenCalledWith("site-1", "category-1")
    expect(resolveRelationsForSidebar).toHaveBeenCalledWith([{ target: "lead", ids: ["customer-1"] }], "site-1")
    expect(result.current.chartData.map(point => [point.id, point.values.Amount])).toEqual([
      ["older", 10], ["current-record", 20],
    ])
    expect(result.current.chartData[1].rawDate.toISOString()).toBe("2026-01-03T12:00:00.000Z")
    expect(result.current.metaAnalysis).toEqual({
      activity: { totalRecords: 2, avgPeriodicity: 2, daysSinceFirst: 4, daysSinceLast: 2 },
      numericStats: [{ name: "Amount", avg: "15.0", min: 10, max: 20, current: 20, trend: "33.3" }],
      categoricalStats: [{ name: "Status", mode: "Won", count: 2 }],
    })
    expect(result.current.macroAnalysis).toEqual({
      totalRecords: 3,
      numericStats: [{ name: "Amount", avg: "40.0", min: 10, max: 90 }],
      categoricalStats: [{ name: "Status", type: "select", modeId: "Won", count: 3 }],
    })
    expect(result.current.dynamicCrosses).toEqual([{
      type: "cat_vs_num", catName: "Status", catVal: "Won", isRelation: false,
      numName: "Amount", subsetAvg: 15, overallAvg: 40, diff: -62.5, count: 2,
    }])

    rerender({ ...props, formData: { Amount: 50, Status: "Won" } })
    expect(result.current.numericData).toEqual([{ name: "Amount", value: 50 }])
    expect(result.current.chartData.map(point => point.values.Amount)).toEqual([10, 20])
    expect(history[1].data.Amount).toBe(20)
  })

  it("reorders activity by saved primary date and falls back per observation", async () => {
    const date = { id: "day", name: "Day", type: "date" }
    const record = insightRecord({ data: { Amount: 20, Day: "2026-01-01" } })
    const fallback = insightRecord({ id: "fallback", created_at: "2026-01-03T00:00:00", data: { Amount: 10, Day: "2026-02-30" } })
    const template = { name: "Measurements", primary_date_field_id: "day" }
    jest.mocked(getRecords).mockResolvedValue({ records: [fallback, record], error: null })
    const props = { fields: [fields[0], date], formData: { Day: "2026-01-05" }, record: { ...record, category: template } }
    const { result, rerender } = renderHook(current => useRecordInsights(current), { initialProps: props })
    await waitFor(() => expect(result.current.chartData.map(point => point.id)).toEqual([record.id, fallback.id]))
    expect(result.current.metaAnalysis?.activity.avgPeriodicity).toBe(2)
    rerender({ ...props, record: { ...props.record, data: { Amount: 20, Day: "2026-01-05" } } })
    expect(result.current.chartData.map(point => point.id)).toEqual([fallback.id, record.id])
  })

  it("ignores empty categorical values and preserves deduplicated category correlations", async () => {
    const props = {
      fields: [
        { id: "status", name: "Status", type: "select" },
        { id: "region", name: "Region", type: "text" },
      ],
      formData: { Status: "Won", Region: "North" },
      record: insightRecord(),
    }
    jest.mocked(getRecords).mockResolvedValue({
      records: [
        insightRecord({ id: "one", data: { Status: "Won", Region: "North" } }),
        insightRecord({ id: "two", data: { Status: "Won", Region: "North" } }),
        insightRecord({ id: "empty", data: { Status: "", Region: undefined } }),
      ],
      error: null,
    })
    const { result } = renderHook(() => useRecordInsights(props))
    await waitFor(() => expect(result.current.macroAnalysis?.totalRecords).toBe(3))
    expect(result.current.macroAnalysis?.categoricalStats).toEqual([
      { name: "Status", type: "select", modeId: "Won", count: 3 },
      { name: "Region", type: "text", modeId: "North", count: 3 },
    ])
    expect(result.current.dynamicCrosses).toEqual([{
      type: "cat_vs_cat", catName: "Status", catVal: "Won", isRelation: false,
      otherCatName: "Region", otherCatVal: "North", isOtherRelation: false,
      count: 2, totalSubset: 2, percentage: 100,
    }])
  })
})