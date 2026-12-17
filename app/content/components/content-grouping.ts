import { useMemo } from "react"
import { useLocalization } from "@/app/context/LocalizationContext"
import type { GroupingField } from "@/lib/collections/grouping"
import type { ContentItem } from "../actions"
import { CONTENT_STATUSES } from "../content-shared"
import type { ContentMoveField } from '../move-content-group'

export type SaveContentMove = (row: ContentItem, field: ContentMoveField, target: string | null) => Promise<void>

const statuses = new Set(CONTENT_STATUSES.map(status => status.id))

export function isVisibleContent(item: ContentItem) {
  return statuses.has(item.status)
}

export function contentByStatus(rows: ContentItem[]) {
  const groups = new Map(CONTENT_STATUSES.map(status => [status.id, [] as ContentItem[]]))
  for (const row of rows) groups.get(row.status)?.push(row)
  return groups
}

export function useContentGroupingFields(segments: { id: string; name: string }[], campaigns: { id: string; title: string }[], save?: SaveContentMove) {
  const { t } = useLocalization()
  return useMemo<GroupingField<ContentItem>[]>(() => {
    const segmentNames = new Map(segments.map(segment => [segment.id, segment.name]))
    const campaignNames = new Map(campaigns.map(campaign => [campaign.id, campaign.title]))
    const edit = (field: ContentMoveField, getTarget: (row: ContentItem) => string | null | undefined) => save && ({ getTarget,
      allowClear: field !== 'type', save: (row: ContentItem, target: string | null) => save(row, field, target) })
    return [
      { value: "type", label: t("content.table.contentType"), getValue: row => t(`content.types.${row.type}`), move: edit('type', row => row.type) },
      { value: "segment", label: t("content.table.segment"), getValue: row => row.segment_id && segmentNames.get(row.segment_id), move: edit('segment', row => row.segment_id) },
      { value: "campaign", label: t("content.table.campaign"), getValue: row => row.campaign_id && campaignNames.get(row.campaign_id), move: edit('campaign', row => row.campaign_id) },
      { value: "rating", label: t("content.detail.performanceRating"), getValue: row => row.performance_rating,
        move: edit('rating', row => row.performance_rating === null ? null : /^[0-5]$/.test(String(row.performance_rating)) ? String(row.performance_rating) : undefined) },
    ]
  }, [segments, campaigns, t, save])
}
