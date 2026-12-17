import type { SupabaseClient } from "@supabase/supabase-js"
import { getRelationTargetConfig } from "./relation-target"
import { hasSiteCompanyLinks } from "./relation-query"
import { relationValueIds, retainedEmptyRelation } from "./relation-values"
import { recordScalarFieldValue } from "./field-values"
import { visibleRecordFields } from "./field-visibility"
import { multipleSelectUnavailable, supportsSelectFields } from "./select-capability"
import {
  isRecordObject, recordUuid, validateScalarValue, validateTemplateFields,
  type Validation, type ValidatedTemplateField,
} from "./template-validation"

export type RecordWriteValues = {
  site_id: string
  category_id: string
  data: unknown
  relations: unknown
  status: string
}

async function readableTargets(supabase: SupabaseClient, siteId: string, field: ValidatedTemplateField, ids: string[]): Promise<boolean> {
  const target = field.relationTarget ?? "lead"
  const config = getRelationTargetConfig(target)
  if (!config) return false
  let query = supabase.from(config.table).select(config.idField).in(config.idField, ids)
  if (target !== "company") query = query.eq("site_id", siteId)
  if (target === "record" || target === "record_category") query = query.is("deleted_at", null)
  if (target === "record" && field.targetCategoryId) query = query.eq("category_id", field.targetCategoryId)
  if (target === "team_member") {
    query = query.eq("status", "active")
      .or("license_suspended.is.null,license_suspended.eq.false")
      .or("manually_disabled.is.null,manually_disabled.eq.false")
  }
  const { data, error } = await query
  if (error || !data) return false
  const visible = new Set(data.map(row => (row as unknown as Record<string, string>)[config.idField]))
  if (!ids.every(id => visible.has(id))) return false
  if (target !== "company") return true
  return hasSiteCompanyLinks(supabase, siteId, ids)
}

/** Call with a user-scoped client after authentication and source authorization.
 * Previous values must come from the database, never the request. This is admission
 * validation, not a substitute for RLS or database concurrency/integrity guards.
 */
export async function validateRecordWrite(
  supabase: SupabaseClient,
  input: RecordWriteValues,
  previous?: RecordWriteValues,
): Promise<Extract<Validation, { valid: false }> | { valid: true; templateFields: ValidatedTemplateField[] }> {
  const fail = (error: string) => ({ valid: false as const, error })
  if (!recordUuid.test(input.site_id) || !recordUuid.test(input.category_id)) return fail("Invalid site or category")
  // Nullable legacy columns represent empty objects; do not rewrite the input.
  const data = input.data === null ? {} : input.data
  const relations = input.relations === null ? {} : input.relations
  if (!isRecordObject(data) || !isRecordObject(relations)) return fail("Record data and relations must be objects")
  if (typeof input.status !== "string" || !input.status.trim()) return fail("Invalid record status")
  try {
    const category = await supabase.from("record_categories").select("id, template_fields, system_key")
      .eq("site_id", input.site_id).eq("id", input.category_id).is("deleted_at", null).maybeSingle()
    if (category.error || !category.data) return fail("Category not found or access denied")
    const template = validateTemplateFields(category.data.template_fields ?? [])
    if (!template.valid) return template
    const activeFields = visibleRecordFields(template.fields)
    const hiddenKeys = new Set(template.fields.filter(field => field.hidden).map(field => field.name))
    const relationFields = new Map(activeFields.filter(field => field.type === "relation").map(field => [field.name, field]))
    const oldRelations = previous && previous.site_id === input.site_id && previous.category_id === input.category_id
      && isRecordObject(previous.relations) ? previous.relations : {}
    const retainedEmpty = (key: string, value: unknown) => Object.hasOwn(oldRelations, key) && retainedEmptyRelation(value, oldRelations[key])
    const unchanged = (values: Record<string, unknown>, key: string, value: unknown) =>
      Object.hasOwn(values, key) && JSON.stringify(values[key]) === JSON.stringify(value)
    for (const [key, value] of Object.entries(relations)) {
      if (hiddenKeys.has(key)) {
        if (!unchanged(oldRelations, key, value)) return fail(`Hidden field cannot be edited: ${key}`)
        continue
      }
      if (value === null || value === "") continue
      if (!relationFields.has(key)) {
        if (retainedEmpty(key, value)) continue
        // Preserve historical opaque links only when unchanged; never reinterpret them.
        if (typeof value !== "string" || !Object.hasOwn(oldRelations, key) || oldRelations[key] !== value) return fail(`Unknown relation field: ${key}`)
      }
    }
    const dataFields = new Set(activeFields.filter(field => field.type !== "relation").map(field => field.name))
    const oldData = previous && previous.site_id === input.site_id && previous.category_id === input.category_id
      && isRecordObject(previous.data) ? previous.data : {}
    const feedbackMetadata = new Set(["agent_id", "instance_id", "conversation_id", "command_id", "message_id", "feedback_by"])
    for (const [key, value] of Object.entries(data)) {
      if (hiddenKeys.has(key)) {
        if (!unchanged(oldData, key, value)) return fail(`Hidden field cannot be edited: ${key}`)
        continue
      }
      if (dataFields.has(key)) continue
      if (category.data.system_key === "ai-feedback" && feedbackMetadata.has(key)) continue
      if (!unchanged(oldData, key, value)) return fail(`Unknown data field: ${key}`)
    }
    // Preserve unchanged legacy data and the known ai-feedback metadata contract.
    // Drafts can be saved incrementally; only non-drafts require complete fields.
    for (const field of activeFields) {
      const values = field.type === "relation" ? relations : data
      const value = Object.hasOwn(values, field.name) ? values[field.name] : undefined
      // A downgraded single-select may retain a stored [], but new choices must be scalar.
      if (field.type === "select" && !field.multiple && Array.isArray(value) && !value.length && !unchanged(oldData, field.name, value)) {
        return fail(`${field.label || field.name}: must be one of the configured options`)
      }
      // A template edit leaves the old JSON in place. Validate a retained
      // empty sentinel as missing, including requiredness on non-drafts.
      const checked = field.type !== "relation" ? recordScalarFieldValue(field.type, value)
        : retainedEmpty(field.name, value) ? undefined : value
      const scalar = validateScalarValue(field, checked, input.status !== "draft")
      if (!scalar.valid) return scalar
      if (field.type !== "relation" || value === undefined || value === null || value === "") continue
      // Retained historical links can be reordered or removed without re-reading
      // their targets. Only database values in the original scope get this exception.
      const previousIds = new Set(relationValueIds(field, oldRelations[field.name]))
      const added = relationValueIds(field, value).filter(id => !previousIds.has(id))
      if (!added.length) continue
      if (field.relationTarget === "person") return fail(`${field.label || field.name}: person links are unsupported`)
      if (!await readableTargets(supabase, input.site_id, field, added)) {
        return fail(`${field.label || field.name}: target not found or access denied`)
      }
    }
    if (!await supportsSelectFields(supabase, activeFields)) return fail(multipleSelectUnavailable)
    return { valid: true, templateFields: template.fields }
  } catch {
    return fail("Unable to validate record targets")
  }
}