import { relationEntries } from "../../lib/entity-preview-request"
import { useEffect, useState } from "react"
import { getHistoricalRelatedRecords, type RecordItem } from "../../actions"
import { useScopedPreviewState } from "../../hooks/useScopedPreviewState"
import type { InsightsTabProps } from "./insights-types"

export function useMetricHistory({ fields, record, relationsData }: InsightsTabProps) {
  const selectionScope = JSON.stringify([record?.site_id, record?.category_id, record?.id])
  const [selection, setSelection] = useScopedPreviewState<{ name: string; id?: string } | null>(selectionScope, null)
  const subjects = relationEntries(fields, relationsData ?? {})
  const selected = subjects.find(({ field, id }) => field.name === selection?.name
    && (selection.id === id || (!selection.id && field.relationCardinality !== "many")))
    ?? (subjects.length === 1 ? subjects[0] : null)
  const primaryRelationName = selected?.field.name ?? null
  const primaryRelationId = selected?.id ?? null
  const enabled = !!(record?.site_id && record.category_id && primaryRelationName && primaryRelationId)
  const [attempt, setAttempt] = useState(0)
  const scope = JSON.stringify([selectionScope, primaryRelationName, primaryRelationId, attempt])
  const [state, setState] = useScopedPreviewState<{
    records: RecordItem[]; status: "idle" | "loading" | "ready" | "error"
  }>(scope, { records: [], status: enabled ? "loading" : "idle" })

  useEffect(() => {
    if (!enabled || !record?.category_id || !primaryRelationName || !primaryRelationId) return
    let active = true
    setState({ records: [], status: "loading" })
    getHistoricalRelatedRecords(record.category_id, primaryRelationName, primaryRelationId)
      .then(result => {
        if (active) setState(result.error || !result.records
          ? { records: [], status: "error" }
          : { records: result.records, status: "ready" })
      })
      .catch(() => { if (active) setState({ records: [], status: "error" }) })
    return () => { active = false }
  }, [enabled, record?.category_id, primaryRelationName, primaryRelationId, scope, setState])

  return {
    history: state.records, historyStatus: state.status,
    primaryRelationName, primaryRelationId,
    setHistoryRelation: (name: string, id?: string) => setSelection({ name, id }), retryHistory: () => setAttempt(value => value + 1),
  }
}