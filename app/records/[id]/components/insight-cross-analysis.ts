import type { RecordItem } from "../../actions"
import { relationValueIds } from "../../lib/relation-values"
import { selectFieldValues } from "../../lib/field-values"
import type { InsightCross, InsightField, InsightsTabProps } from "./insights-types"
import { metricNumber } from "./record-metrics"

export interface InsightGroup {
  field: InsightField
  value: string
  records: RecordItem[]
}

export function categoryValues(field: InsightField, data: RecordItem["data"], relations?: InsightsTabProps["relationsData"]): string[] {
  if (field.type === "relation") return relationValueIds(field, relations?.[field.name])
  const value = data?.[field.name]
  if (field.type === "select" && field.multiple) return selectFieldValues(value)
  return typeof value === "string" && value !== "" ? [value] : []
}

export function analyzeInsightGroups(history: RecordItem[], categoricalFields: InsightField[], numberFields: InsightField[],
  formData: InsightsTabProps["formData"], relations: InsightsTabProps["relationsData"]) {
  const relationGroups: InsightGroup[] = []
  const crosses: InsightCross[] = []
  const seenPairs = new Set<string>()

  // Index only requested buckets, in selection order. Keep all historical values
  // in the column: an unselected ID can still be the mode of another group.
  const columns = categoricalFields.map(field => {
    const buckets = new Map(categoryValues(field, formData, relations).map(value => [value, [] as number[]]))
    const values = history.map((row, index) => {
      const ids = categoryValues(field, row.data, row.relations)
      for (const id of ids) buckets.get(id)?.push(index)
      return ids
    })
    return { field, buckets, values }
  })
  if (!columns.some(column => column.buckets.size)) return { crosses, relationGroups }
  const metrics = numberFields.map(field => {
    const values = history.map(row => metricNumber(row.data?.[field.name]))
    let sum = 0, count = 0
    for (const value of values) if (value !== null) { sum += value; count++ }
    return { field, values, overallAvg: count ? sum / count : 0 }
  })

  for (const { field, buckets } of columns) {
    // Links that always occur together have identical ordered row positions.
    // Summarize such a subset once, but emit every link's crosses and carousel.
    function summarize(indices: number[]) {
      const records = field.type === "relation" ? indices.map(i => history[i]) : []
      const numeric = metrics.flatMap(({ field, values, overallAvg }) => {
        if (indices.length < 2 || !(overallAvg > 0)) return []
        let sum = 0, count = 0
        for (const i of indices) {
          const value = values[i]
          if (value !== null) { sum += value; count++ }
        }
        if (!count) return []
        const subsetAvg = sum / count
        return [{ numName: field.name, subsetAvg, overallAvg, diff: ((subsetAvg - overallAvg) / overallAvg) * 100 }]
      })
      const modes = columns.flatMap(other => {
        if (indices.length < 2 || other.field.name === field.name) return []
        const frequencies: Record<string, number> = Object.create(null)
        for (const i of indices) for (const value of other.values[i]) frequencies[value] = (frequencies[value] || 0) + 1
        let mode = "", count = 0
        // Object enumeration order is the original tie-breaker, including for numeric keys.
        for (const [value, frequency] of Object.entries(frequencies)) {
          if (frequency > count) { mode = value; count = frequency }
        }
        if (!mode || count / indices.length < 0.5) return []
        return [{ otherCatName: other.field.name, otherCatVal: mode, isOtherRelation: other.field.type === "relation",
          count, totalSubset: indices.length, percentage: Math.round(count / indices.length * 100) }]
      })
      return { records, numeric, modes }
    }

    const summaries = new Map<string, ReturnType<typeof summarize>>()
    for (const [value, indices] of buckets) {
      const key = indices.join(",")
      const summary = summaries.get(key) ?? summarize(indices)
      summaries.set(key, summary)
      if (field.type === "relation") relationGroups.push({ field, value, records: summary.records })
      const context = { catName: field.name, catVal: value, isRelation: field.type === "relation" }
      for (const stats of summary.numeric) crosses.push({ type: "cat_vs_num", ...context, ...stats, count: indices.length })
      for (const mode of summary.modes) {
        const pair = JSON.stringify([[field.name, value], [mode.otherCatName, mode.otherCatVal]].sort())
        if (seenPairs.has(pair)) continue
        seenPairs.add(pair)
        crosses.push({ type: "cat_vs_cat", ...context, ...mode })
      }
    }
  }
  return { crosses, relationGroups }
}