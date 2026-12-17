import type { GroupingField, GroupMove } from '@/lib/collections/grouping'
import { isRealSiteId } from '@/lib/demo-utils'
import type { RecordCategory, RecordItem } from '../actions'
import { recordFieldLabel } from './field-values'
import { visibleRecordFields } from './field-visibility'
import { recordPropertyUpdate, type SaveRecordProperty } from './record-properties'
import { isRecordObject, recordSelectOptionsError, type ValidatedTemplateField } from './template-validation'

function propertyMove(category: RecordCategory, field: ValidatedTemplateField, save: SaveRecordProperty): GroupMove<RecordItem> {
  const property = { key: 'field', field, label: recordFieldLabel(field) } as const
  const getTarget = (row: RecordItem) => {
    if (row.site_id !== category.site_id || row.category_id !== category.id || row.category?.id !== category.id
      || row.category.site_id !== category.site_id) return undefined
    const own = row.category.template_fields?.find(f => f.id === field.id)
    if (!own || own.hidden || own.name !== field.name || own.type !== field.type || !!own.required !== !!field.required) return undefined
    if (field.type === 'select' && (own.multiple || own.options?.length !== field.options?.length
      || !field.options?.every((option, index) => own.options?.[index] === option))) return undefined
    if (row.data != null && !isRecordObject(row.data)) return undefined
    const value: unknown = row.data?.[field.name]
    if (value == null || value === '') return null
    if (field.type === 'boolean') return typeof value === 'boolean' ? String(value) : undefined
    return typeof value === 'string' && field.options?.includes(value) ? value : undefined
  }
  const canMove = (row: RecordItem) => !!row.updated_at && isRealSiteId(row.site_id) && getTarget(row) !== undefined
  return {
    getTarget, canMove, allowClear: !field.required,
    async save(row, target) {
      if (!canMove(row) || (target === null ? field.required : field.type === 'boolean'
        ? target !== 'true' && target !== 'false' : !field.options?.includes(target))) {
        throw new Error('This record property cannot be moved to that group.')
      }
      if (getTarget(row) === target) return
      const value = field.type === 'boolean' && target !== null ? target === 'true' : target
      const result = await save(row, recordPropertyUpdate(row, property, value))
      if (result.error || result.conflict) throw new Error(result.error || 'The record changed. Reload before editing.')
    },
  }
}

/** The active collection defines which properties the list admits. Never inspect arbitrary JSON keys or linked IDs. */
export function recordGroupingFields(category: RecordCategory | undefined, t: (key: string) => string, save?: SaveRecordProperty): GroupingField<RecordItem>[] {
  if (!category) return []
  return visibleRecordFields(category.template_fields ?? [])
    .filter(field => (field.type === 'select' && !field.multiple) || field.type === 'boolean')
    .map(field => ({
      value: `property:${category.id}:${field.id}`, label: recordFieldLabel(field),
      move: save && isRealSiteId(category.site_id) && (field.type === 'boolean' || !recordSelectOptionsError(field.options))
        ? propertyMove(category, field, save) : undefined,
      getValue: record => {
        if (record.category_id !== category.id || record.site_id !== category.site_id) return null
        const value: unknown = record.data?.[field.name]
        if (field.type === 'boolean') return typeof value === 'boolean' ? t(value ? 'collectionGrouping.yes' : 'collectionGrouping.no') : null
        return typeof value === 'string' ? value : null
      },
    }))
}