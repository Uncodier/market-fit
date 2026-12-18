"use server"

import { randomUUID } from "node:crypto"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { userCanOnSite } from "@/lib/permissions/site-access"
import { updateRecordCategory, type RecordCategory } from "../actions"
import type { RecordCategoryPropertyChange } from "../lib/category-property-change"
import { recordFieldLabel } from "../lib/field-values"
import { visibleRecordFields } from "../lib/field-visibility"
import { MAX_SELECT_OPTIONS } from "../lib/select-option-colors"
import type { ValidatedTemplateField } from "../lib/template-validation"

const id = z.string().min(1).max(240)
const label = z.string().trim().min(1).max(240)
const add = z.object({ kind: z.literal("add"), label })
const changeSchema = z.union([
  add.extend({ fieldType: z.enum(["text", "description", "number", "date", "boolean", "location", "file", "table"]) }).strict(),
  add.extend({ fieldType: z.literal("select"), options: z.array(z.string().max(1000)).min(1).max(MAX_SELECT_OPTIONS),
    optionColors: z.array(z.object({ value: z.string().max(1000), color: z.string().regex(/^#[\da-f]{6}$/i) }).strict()).max(MAX_SELECT_OPTIONS).optional(),
    multiple: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal("rename"), fieldId: id, label }).strict(),
  z.object({ kind: z.literal("move"), fieldId: id, targetId: id, placement: z.enum(["before", "after"]) }).strict(),
])
const request = z.object({ recordId: z.string().uuid(), categoryId: z.string().uuid(), version: z.string().datetime({ offset: true }), change: changeSchema })
const stale = "The category changed. Reload the record before editing its properties again."
const denied = "You do not have permission to edit this category."
type Snapshot = Pick<RecordCategory, "id" | "site_id" | "updated_at" | "template_fields">

function changeFields(fields: ValidatedTemplateField[], change: RecordCategoryPropertyChange) {
  const visible = visibleRecordFields(fields)
  if (change.kind !== "add" && !visible.some(field => field.id === change.fieldId)) return { error: stale }
  if (change.kind !== "move" && visible.some(field => (change.kind === "add" || field.id !== change.fieldId)
    && recordFieldLabel(field).toLowerCase() === change.label.toLowerCase())) return { error: "A property with this name already exists." }
  if (change.kind === "rename") return { fields: fields.map(field => field.id === change.fieldId ? { ...field, label: change.label } : field) }
  if (change.kind === "add") {
    const id = randomUUID()
    return { fields: [...fields, { id, name: `property_${id.replaceAll("-", "")}`, label: change.label, type: change.fieldType,
      ...(change.fieldType === "select" && { options: change.options, optionColors: change.optionColors, ...(change.multiple && { multiple: true }) }),
    }] }
  }
  const source = visible.find(field => field.id === change.fieldId)!
  const ordered = visible.filter(field => field !== source)
  const target = ordered.findIndex(field => field.id === change.targetId)
  if (target < 0) return { error: stale }
  ordered.splice(target + Number(change.placement === "after"), 0, source)
  let index = 0
  return { fields: fields.map(field => field.hidden ? field : ordered[index++]) }
}

export async function changeRecordCategoryProperty(recordId: string, categoryId: string, version: string, change: RecordCategoryPropertyChange):
Promise<{ category: Snapshot } | { error: string }> {
  const parsed = request.safeParse({ recordId, categoryId, version, change })
  if (!parsed.success) return { error: "Invalid category property change." }
  try {
    const client = await createClient()
    if (client._isDemo) return { error: "Demo records are read-only." }
    const auth = await client.auth.getUser()
    if (auth.error || !auth.data.user || auth.data.user.is_anonymous) return { error: denied }
    const { data, error } = await client.from("records")
      .select("site_id, category_id, record_can_edit, category:record_categories!records_category_site_fkey(id, site_id, updated_at, template_fields)")
      .eq("id", parsed.data.recordId).maybeSingle()
    const category = data?.category as Snapshot | null
    if (error || data?.record_can_edit !== true || !category || category.id !== data.category_id || category.site_id !== data.site_id ||
      category.id !== parsed.data.categoryId || !await userCanOnSite(client, category.site_id, "update")) return { error: denied }
    if (category.updated_at !== parsed.data.version) return { error: stale }
    const next = changeFields(category.template_fields ?? [], parsed.data.change)
    if (!next.fields) return { error: next.error }
    // The same versioned write as the category editor validates stored values, targets and capabilities.
    const result = await updateRecordCategory(category.id, { template_fields: next.fields }, category.updated_at)
    if (!result.category) return { error: result.conflict ? stale : result.error || "Unable to save the category property." }
    const saved: Snapshot = result.category
    return { category: { id: saved.id, site_id: saved.site_id, updated_at: saved.updated_at, template_fields: visibleRecordFields(saved.template_fields) } }
  } catch {
    return { error: "Unable to confirm the change. Reload the record and check its properties." }
  }
}