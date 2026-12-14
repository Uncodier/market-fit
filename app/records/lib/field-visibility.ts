import type { ValidatedTemplateField } from "./template-validation"
import type { RecordItem } from "../actions"

export function visibleRecordFields<T extends { hidden?: boolean }>(fields: T[]): T[] {
  return fields.some(field => field?.hidden === true) ? fields.filter(field => field?.hidden !== true) : fields
}

export function hideRecordField(field: ValidatedTemplateField): ValidatedTemplateField {
  // The database also validates required relations. Keep the contract and storage
  // key, but make the field optional so new records do not need a hidden value.
  return { ...field, hidden: true, required: false }
}

/** Keep the read model in sync with the active template, including consumers
 * such as graph summaries that read values directly instead of using fields. */
export function projectVisibleRecord<T extends RecordItem>(record: T, fields = record.category?.template_fields): T {
  if (!fields) return record
  const visible = visibleRecordFields(fields)
  if (visible === fields) return record
  const keys = new Set(fields.filter(field => field.hidden).map(field => field.name))
  const exclude = <T>(values: Record<string, T>) => values && Object.fromEntries(
    Object.entries(values).filter(([name]) => !keys.has(name)),
  )
  return { ...record, data: exclude(record.data), relations: exclude(record.relations),
    ...(record.category && { category: { ...record.category, template_fields: visible } }) }
}

export function retainHiddenFieldValues(
  fields: ValidatedTemplateField[],
  values: Record<string, unknown>,
  previous: Record<string, unknown>,
) {
  const next = { ...values }
  for (const field of fields) {
    if (field.hidden && Object.hasOwn(previous, field.name) && !Object.hasOwn(next, field.name)) {
      next[field.name] = previous[field.name]
    }
  }
  return next
}