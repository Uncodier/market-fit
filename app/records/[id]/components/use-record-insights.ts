import { relationValueIds } from "../../lib/relation-values"
import { useScopedPreviewState } from "../../hooks/useScopedPreviewState"
import { buildPreviewRequests, fieldPreviewKey, fetchPreviewBatches } from "../../lib/entity-preview-request"
import { useEffect, useMemo, useState } from "react"
import { getRecords, type RecordItem } from "../../actions"
import { useMetricHistory } from "./use-metric-history"
import { primaryDateField } from "../../lib/primary-date"
import { isMetricNumber, metricNumber, resolveInsightDate, savedMetricRecords } from "./record-metrics"
import type { InsightChartPoint, InsightsTabProps } from "./insights-types"
import { analyzeInsightGroups } from "./insight-cross-analysis"

export function useRecordInsights({ fields, formData, description, record, relationsData }: InsightsTabProps) {
  // 1. Text Summary (Placeholder for AI generation or just showing the description)
  const hasDescription = !!description || fields.some(f => f.type === 'description' && formData[f.name])

  // 2. Numeric Charts
  const numberFields = useMemo(() => fields.filter(f => f.type === 'number'), [fields])
  const dateField = primaryDateField(fields, record?.category?.primary_date_field_id)
  const dateFieldName = dateField?.name
  
  // 3. Select / Pie Charts
  const selectFields = fields.filter(f => f.type === 'select' && formData[f.name])
  const categoricalFields = useMemo(() => fields.filter(f => {
    if (f.type === 'relation') return relationsData?.[f.name] !== undefined
    return (f.type === 'select' || f.type === 'text') && formData[f.name]
  }), [fields, formData, relationsData])
  
  // 4. File / Images
  const fileFields = fields.filter(f => f.type === 'file' && formData[f.name])

  // History logic
  const { history, historyStatus: relationStatus, primaryRelationName, primaryRelationId, setHistoryRelation, retryHistory: retryRelation } =
    useMetricHistory({ fields, formData, record, relationsData })
  const [categoryAttempt, setCategoryAttempt] = useState(0)
  const categoryScope = JSON.stringify([record?.site_id, record?.category_id, categoryAttempt])
  const [categoryHistory, setCategoryHistory] = useScopedPreviewState<RecordItem[]>(categoryScope, [])
  const [categoryStatus, setCategoryStatus] = useScopedPreviewState<typeof relationStatus>(categoryScope,
    record?.site_id && record.category_id ? "loading" : "idle")

  // Resolve the actual name of the related entity for UI context
  const savedPreviewRelations = fields.some(field => field.aiPreview?.enabled) ? record?.relations : undefined
  const labelScope = JSON.stringify([record?.site_id, primaryRelationName, primaryRelationId, relationsData, savedPreviewRelations])
  const [primaryRelationLabel, setPrimaryRelationLabel] = useScopedPreviewState<string | null>(labelScope, null)
  const [allRelationLabels, setAllRelationLabels] = useScopedPreviewState<Record<string, string>>(labelScope, {})
  
  const activeRelations = useMemo(() => {
    return fields.filter(f => f.type === 'relation' && relationValueIds(f, relationsData?.[f.name]).length)
  }, [fields, relationsData])

  const labelRequests = useMemo(() => [
    ...buildPreviewRequests(activeRelations, relationsData),
    ...(savedPreviewRelations !== relationsData ? buildPreviewRequests(fields, savedPreviewRelations) : []),
  ], [activeRelations, fields, relationsData, savedPreviewRelations])
  
  useEffect(() => {
    let active = true
    setAllRelationLabels({})
    setPrimaryRelationLabel(null)
    if (labelRequests.length > 0 && record?.site_id) {
      const siteId = record.site_id
      import("../../actions").then(({ resolveRelationsForSidebar }) => {
        if (!active) return
        fetchPreviewBatches(labelRequests, siteId, resolveRelationsForSidebar).then(res => {
          if (!active) return
          setAllRelationLabels(res)
          const primaryField = activeRelations.find(field => field.name === primaryRelationName)
          setPrimaryRelationLabel(primaryField && primaryRelationId ? res[fieldPreviewKey(primaryField, primaryRelationId)] || null : null)
        })
      })
    }
    return () => { active = false }
  }, [activeRelations, labelRequests, primaryRelationId, primaryRelationName, record?.site_id, setAllRelationLabels, setPrimaryRelationLabel])

  useEffect(() => {
    let active = true
    if (record?.category_id && record?.site_id) {
      setCategoryStatus("loading")
      getRecords(record.site_id, record.category_id)
        .then(({ records, error }) => {
          if (!active) return
          setCategoryStatus(error || !records ? "error" : "ready")
          setCategoryHistory(records ?? [])
        })
        .catch(() => { if (active) setCategoryStatus("error") })
    } else {
      setCategoryStatus("idle")
      setCategoryHistory([])
    }
    return () => { active = false }
  }, [record?.category_id, record?.site_id, setCategoryHistory, setCategoryStatus])

  // Only relation-free templates use the whole collection; an empty subject is not a wildcard.
  const collectionHistory = !!record?.id && !fields.some(field => field.type === "relation")
  const historyStatus = collectionHistory ? categoryStatus : relationStatus
  const retryHistory = collectionHistory ? () => setCategoryAttempt(attempt => attempt + 1) : retryRelation
  const observations = collectionHistory ? categoryHistory : history
  const metricRecords = useMemo(() => savedMetricRecords(
    observations, record, primaryRelationName, primaryRelationId, fields.find(f => f.name === primaryRelationName)?.relationCardinality,
  ), [observations, record, primaryRelationName, primaryRelationId, fields])

  // Activity is based on saved timestamps, never the time the panel was opened.
  const chartData = useMemo<InsightChartPoint[]>(() => {
    if (!numberFields.length || historyStatus === "loading" || historyStatus === "error") return []
    return metricRecords.flatMap(item => {
      const { timestamp } = resolveInsightDate(item, dateFieldName, true)
      if (timestamp === null) return []
      const rawDate = new Date(timestamp)
      return [{ id: item.id, rawDate, date: rawDate.toLocaleDateString(),
        values: Object.fromEntries(numberFields.map(field => [field.name, metricNumber(item.data?.[field.name])])),
      }]
    }).sort((a, b) => a.rawDate.getTime() - b.rawDate.getTime())
  }, [metricRecords, numberFields, historyStatus, dateFieldName])

  const numericData = numberFields.map(field => ({ name: field.name, value: metricNumber(formData[field.name]) }))

  // Macro-analysis computations (Category level)
  const macroAnalysis = useMemo(() => {
    if (categoryHistory.length === 0) return null

    const totalRecords = categoryHistory.length

    // Keep undated rows in non-temporal aggregates, after dated rows.
    const sorted = categoryHistory.map(item => ({
      item, timestamp: resolveInsightDate(item, dateFieldName, true).timestamp ?? Infinity,
    })).sort((a, b) => a.timestamp - b.timestamp).map(({ item }) => item)
    
    // Numeric field stats
    const numericStats = numberFields.map(f => {
      const values = sorted.map(p => metricNumber(p.data?.[f.name])).filter(isMetricNumber)
      if (values.length === 0) return null

      const max = Math.max(...values)
      const min = Math.min(...values)
      const avg = values.reduce((a, b) => a + b, 0) / values.length

      return {
        name: f.name,
        avg: avg.toFixed(1),
        min,
        max
      }
    }).filter(stat => stat !== null)

    // Categorical mode for select and relation fields
    const categoricalStats = categoricalFields.map(f => {
      const allValues = sorted.flatMap(h => f.type === 'relation'
        ? relationValueIds(f, h.relations?.[f.name]) : [h.data?.[f.name]].filter(Boolean))
      if (f.type !== 'relation' && formData[f.name]) allValues.push(formData[f.name])
      const frequencies: Record<string, number> = Object.create(null)
      allValues.forEach(val => {
        frequencies[val] = (frequencies[val] || 0) + 1
      })

      let modeId: string | null = null
      let maxFreq = 0
      for (const [val, freq] of Object.entries(frequencies)) {
        if (freq > maxFreq) {
          maxFreq = freq
          modeId = val
        }
      }

      return {
        name: f.name,
        type: f.type,
        modeId,
        count: maxFreq
      }
    }).filter((stat): stat is typeof stat & { modeId: string } => stat.modeId !== null)

    return {
      totalRecords,
      numericStats,
      categoricalStats
    }
  }, [categoryHistory, numberFields, categoricalFields, formData, relationsData, dateFieldName])
  const [macroRelationLabels, setMacroRelationLabels] = useScopedPreviewState<Record<string, string>>(record?.site_id, {})

  useEffect(() => {
    let active = true
    setMacroRelationLabels({})
    if (macroAnalysis?.categoricalStats && record?.site_id) {
      const siteId = record.site_id
      const values = Object.fromEntries(macroAnalysis.categoricalStats
        .filter(stat => stat.type === "relation").map(stat => [stat.name,
          fields.find(f => f.name === stat.name)?.relationCardinality === "many" ? [stat.modeId] : stat.modeId]))
      const entitiesToResolve = buildPreviewRequests(fields, values)
      if (entitiesToResolve.length > 0) {
        import("../../actions").then(({ resolveRelationsForSidebar }) => {
          if (!active) return
          fetchPreviewBatches(entitiesToResolve, siteId, resolveRelationsForSidebar).then(res => {
            if (active) setMacroRelationLabels(res)
          })
        })
      }
    }
    return () => { active = false }
  }, [macroAnalysis?.categoricalStats, fields, record?.site_id, setMacroRelationLabels])

  const { crosses: dynamicCrosses, relationGroups } = useMemo(() => analyzeInsightGroups(
    categoryHistory, categoricalFields, numberFields, formData, relationsData,
  ), [categoryHistory, categoricalFields, numberFields, formData, relationsData])

  // Cross-analysis follows the form. Image generation follows saved links only.
  const previewRelationGroups = useMemo(() => {
    if (!savedPreviewRelations) return []
    if (savedPreviewRelations === relationsData) return relationGroups
    return fields.filter(field => field.type === "relation" && relationValueIds(field, savedPreviewRelations[field.name]).length).flatMap(field =>
      analyzeInsightGroups(categoryHistory, [field], [], {}, savedPreviewRelations).relationGroups)
  }, [categoryHistory, fields, relationGroups, relationsData, savedPreviewRelations])

  const metaAnalysis = useMemo(() => {
    if (chartData.length === 0) return null

    const totalRecords = chartData.length

    // Sort ascending to calculate time differences
    const sorted = [...chartData].sort((a, b) => a.rawDate.getTime() - b.rawDate.getTime())
    const firstDate = sorted[0].rawDate
    const lastDate = sorted[sorted.length - 1].rawDate
    
    const daysSinceFirst = Math.max(0, Math.floor((new Date().getTime() - firstDate.getTime()) / (1000 * 3600 * 24)))
    const daysSinceLast = Math.max(0, Math.floor((new Date().getTime() - lastDate.getTime()) / (1000 * 3600 * 24)))

    // Calculate average periodicity
    let avgPeriodicity = 0
    if (totalRecords > 1) {
      const diffs = []
      for (let i = 1; i < sorted.length; i++) {
        const diffMs = sorted[i].rawDate.getTime() - sorted[i-1].rawDate.getTime()
        diffs.push(diffMs / (1000 * 3600 * 24))
      }
      avgPeriodicity = diffs.reduce((a, b) => a + b, 0) / diffs.length
    }

    // Numeric field stats
    const numericStats = numberFields.map(f => {
      const values = sorted.map(p => p.values[f.name]).filter(isMetricNumber)
      if (values.length === 0) return null

      const max = Math.max(...values)
      const min = Math.min(...values)
      const avg = values.reduce((a, b) => a + b, 0) / values.length
      const current = sorted.find(point => point.id === record?.id)?.values[f.name] ?? null

      let trend: number | null = null
      if (avg > 0 && current !== null) {
        trend = ((current - avg) / avg) * 100
      }

      return {
        name: f.name,
        avg: avg.toFixed(1),
        min,
        max,
        current,
        trend: trend === null ? null : trend.toFixed(1)
      }
    }).filter(stat => stat !== null)

    // Categorical mode (most frequent value)
    const categoricalStats = selectFields.map(f => {
      // Gather historical + current
      const allValues = metricRecords.map(h => h.data?.[f.name]).filter(Boolean)

      const frequencies: Record<string, number> = {}
      allValues.forEach(val => {
        frequencies[val] = (frequencies[val] || 0) + 1
      })

      let mode = null
      let maxFreq = 0
      Object.entries(frequencies).forEach(([val, freq]) => {
        if (freq > maxFreq) {
          maxFreq = freq
          mode = val
        }
      })

      return {
        name: f.name,
        mode,
        count: maxFreq
      }
    }).filter(s => s.mode !== null)

    return {
      activity: {
        totalRecords,
        avgPeriodicity: Math.round(avgPeriodicity),
        daysSinceFirst,
        daysSinceLast
      },
      numericStats,
      categoricalStats
    }
  }, [chartData, numberFields, selectFields, metricRecords, record?.id])

  return {
    hasDescription, numberFields, selectFields, fileFields,
    chartData, numericData, metaAnalysis, macroAnalysis, dynamicCrosses,
    metricRecords, historyStatus, setHistoryRelation, retryHistory,
    primaryRelationName, primaryRelationId, primaryRelationLabel, macroRelationLabels,
    activeRelations, relationGroups, previewRelationGroups, allRelationLabels, categoryHistory, categoryStatus, dateField,
  }
}
