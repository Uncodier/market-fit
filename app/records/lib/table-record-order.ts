import { memberGroupIds } from "./record-members"
import { format } from "date-fns"
import type { RecordItem } from "../actions"
import { recordStatusGroup, recordStatusGroups } from "./record-status"
import { groupCollection, type GroupingField } from "@/lib/collections/grouping"

export const RECORD_GROUP_DEFAULTS = ["status", "category", "team_member", "date"] as const
export type NativeRecordGrouping = typeof RECORD_GROUP_DEFAULTS[number]
export type RecordGrouping = NativeRecordGrouping | GroupingField<RecordItem>

export function groupTableRecords(records: RecordItem[], groupBy: RecordGrouping, missing?: string) {
  const groups: Record<string, RecordItem[]> = Object.create(null)
  const groupLabels: Record<string, string> = Object.create(null)
  if (typeof groupBy !== "string") {
    const buckets = groupCollection(records, groupBy, missing)
    for (const { key, label, rows } of buckets) {
      groups[key] = rows
      groupLabels[key] = label
    }
    return { groupedRecords: groups, groupKeys: buckets.map(group => group.key), groupLabels }
  }

  records.forEach((record) => {
    let key = "unknown"
    if (groupBy === "status") {
      key = recordStatusGroup(record.status)
    } else if (groupBy === "category") {
      key = record.category_id || "uncategorized"
    } else if (groupBy === "date") {
      if (record.created_at) {
        key = format(new Date(record.created_at), "yyyy-MM")
      } else {
        key = "unknown_date"
      }
    } else if (groupBy === "team_member") {
      for (const id of memberGroupIds(record)) (groups[id] ??= []).push(record)
      return
    }

    if (!groups[key]) groups[key] = []
    groups[key].push(record)
  })

  let keys = Object.keys(groups)
  if (groupBy === "status") {
    keys = recordStatusGroups(records).filter(status => groups[status])
  } else if (groupBy === "date") {
    keys = keys.sort((a, b) => b.localeCompare(a)) // sort descending
  } else if (groupBy === "category" || groupBy === "team_member") {
    keys = keys.sort()
  }

  return { groupedRecords: groups, groupKeys: keys, groupLabels }
}

export function getTableRecordOrder(records: RecordItem[], groupBy: RecordGrouping, itemsPerPage: number) {
  if (!Number.isInteger(itemsPerPage) || itemsPerPage < 1) return []
  if (typeof groupBy !== "string") return groupCollection(records, groupBy).flatMap(group => group.rows.map(row => row.id))
  const ids: string[] = []
  for (let start = 0; start < records.length; start += itemsPerPage) {
    // The table groups each page independently after pagination.
    const { groupedRecords, groupKeys } = groupTableRecords(records.slice(start, start + itemsPerPage), groupBy)
    for (const key of groupKeys) ids.push(...groupedRecords[key].map(record => record.id))
  }
  return [...new Set(ids)]
}
