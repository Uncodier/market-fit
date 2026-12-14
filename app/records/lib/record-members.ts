import type { RecordItem } from "../actions"
import { relationValueIds } from "./relation-values"

export function memberGroupField(record: RecordItem) {
  return record.category?.template_fields?.find(field => field.type === "relation" && field.relationTarget === "team_member")
}

export function memberGroupIds(record: RecordItem) {
  const field = memberGroupField(record)
  const ids = field ? relationValueIds(field, record.relations?.[field.name]) : []
  return ids.length ? ids : ["unassigned"]
}

export function recordMemberIds(record: RecordItem) {
  return [...new Set((record.category?.template_fields ?? []).flatMap(field =>
    field.type === "relation" && field.relationTarget === "team_member"
      ? relationValueIds(field, record.relations?.[field.name]) : []))]
}
