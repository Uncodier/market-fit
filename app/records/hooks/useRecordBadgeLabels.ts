import { useEffect, useMemo } from "react"
import { resolveRelationsForSidebar, type RecordItem } from "../actions"
import { buildPreviewRequests, fetchPreviewBatches, mergePreviewRequests } from "../lib/entity-preview-request"
import { useScopedPreviewState } from "./useScopedPreviewState"

// A multi-member card appears in several columns. Resolve badges once for the visible board.
export function useRecordBadgeLabels(records: RecordItem[], siteId?: string) {
  const requests = useMemo(() => {
    const visible = [...new Set(records)].filter(record => record.site_id === siteId)
    return JSON.stringify(mergePreviewRequests(visible.flatMap(record => buildPreviewRequests(
      (record.category?.template_fields ?? []).filter(field => field.relationTarget !== "team_member"), record.relations,
    ))))
  }, [records, siteId])
  const [labels, setLabels] = useScopedPreviewState<Record<string, string>>(JSON.stringify([siteId, requests]), {})
  useEffect(() => {
    if (!siteId || requests === "[]") return
    let active = true
    void fetchPreviewBatches(JSON.parse(requests), siteId, resolveRelationsForSidebar)
      .then(result => { if (active) setLabels(result) })
      .catch(() => { if (active) setLabels({}) })
    return () => { active = false }
  }, [siteId, requests, setLabels])
  return labels
}