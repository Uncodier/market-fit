"use server"

import { z } from "zod"
import { canCommand } from "@/lib/permissions/capabilities"
import { getRecordActionError } from "./lib/action-error"
import { readRelationHistory } from "./lib/relation-history"
import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { after } from "next/server"
import { processRecordEmbeddingsById } from "./lib/record-embedding-worker"
import { validateTemplateFieldUpdate, type ValidatedTemplateField } from "./lib/template-validation"
import { canonicalRelationWrites, type RecordRelationValue } from "./lib/relation-values"
import { validateRecordWrite } from "./lib/validate-record-write"
import { validateTemplateTargets } from "./lib/validate-template-targets"
import { readManyLinkCapability, requireManyLinkCapability } from "./lib/many-link-capability"
import { multipleSelectUnavailable, supportsSelectFields } from "./lib/select-capability"
import { primaryDateField } from "./lib/primary-date"
import { CATEGORY_MARKDOWN_LIMIT } from "./lib/category-markdown"
import { RECORD_CATEGORY_COVER_PRESETS, type RecordCategoryCoverPreset } from "./lib/category-presentation"
import { projectVisibleRecord, retainHiddenFieldValues, visibleRecordFields } from "./lib/field-visibility"
import { moveRecordToTrash, moveCategoryToTrash } from "./trash-actions"
import {
  resolveEntityPreviews as resolveEntityPreviewsAction,
  resolveRelationsForSidebar as resolveRelationsForSidebarAction,
} from "./entity-preview-actions"

const recordIdSchema = z.string().uuid()
const siteIdSchema = z.string().uuid()
const categoryIdSchema = z.string().uuid().toLowerCase()
const updateRecordSchema = z.object({
  category_id: categoryIdSchema.optional(),
  title: z.string().trim().min(1).max(2000).optional(),
  description: z.string().max(100_000).nullable().optional(),
  data: z.record(z.unknown()).optional(),
  relations: z.record(z.unknown()).optional(),
  status: z.string().trim().min(1).max(100).optional(),
}).strict()
const categoryMutationSchema = z.object({
  name: z.string().trim().min(1).max(240),
  description: z.string().max(12_000).nullish(),
  icon: z.string().max(100).nullish(),
  parent_category_id: categoryIdSchema.nullish(),
  template_fields: z.array(z.unknown()).max(200).default([]),
  primary_date_field_id: z.string().min(1).max(240).nullish(),
}).strict()
const createRecordSchema = z.object({
  site_id: siteIdSchema,
  category_id: categoryIdSchema,
  title: z.string().trim().min(1).max(2000),
  description: z.string().max(100_000).optional(),
  data: z.record(z.unknown()).default({}),
  relations: z.record(z.unknown()).default({}),
  status: z.string().trim().min(1).max(100).default("draft"),
}).strict()

async function getAuthenticatedClient(requireWorkspaceUser = false) {
  const supabase = await createClient()
  if (requireWorkspaceUser && supabase._isDemo) throw new Error("Demo records are read-only.")
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user || (requireWorkspaceUser && user.is_anonymous)) throw new Error("Not authenticated")
  return supabase
}

function scheduleRecordEmbedding(recordId: string) {
  after(async () => {
    try {
      await processRecordEmbeddingsById({ recordId })
    } catch (error) {
      console.error("[records] deferred embedding failed", error)
    }
  })
}

export type RecordCategory = {
  id: string
  site_id: string
  name: string
  description: string | null
  content_markdown?: string | null
  cover_preset?: RecordCategoryCoverPreset | null
  cover_asset_id?: string | null
  cover_position?: number
  icon: string | null
  parent_category_id?: string | null
  template_fields: ValidatedTemplateField[]
  sidebar_position?: number | null
  primary_date_field_id?: string | null
  created_at: string
  updated_at: string
}

export type RecordItem = {
  id: string
  site_id: string
  record_can_edit?: boolean
  source_type?: string | null
  source_id?: string | null
  category_id: string
  title: string
  description: string | null
  data: Record<string, any>
  relations: Record<string, RecordRelationValue>
  status: string
  created_at: string
  updated_at: string
  category?: RecordCategory
}

// ----------------------------------------------------------------------------
// Record Categories
// ----------------------------------------------------------------------------

export async function getManyLinkCapability(): Promise<boolean> {
  try {
    return await readManyLinkCapability(await getAuthenticatedClient())
  } catch {
    return false
  }
}

export async function getRecordCategories(siteId: string): Promise<{ categories: RecordCategory[] | null; error: string | null }> {
  try {
    const parsedSiteId = siteIdSchema.parse(siteId)
    const supabase = await getAuthenticatedClient()
    const { data, error } = await supabase
      .from("record_categories")
      .select("*")
      .eq("site_id", parsedSiteId)
      .order("created_at", { ascending: true })

    if (error) throw error
    return { categories: data as RecordCategory[], error: null }
  } catch (error: unknown) {
    console.error("Error in getRecordCategories:", error)
    return { categories: null, error: getRecordActionError(error, "Failed to fetch categories") }
  }
}

export async function createRecordCategory({
  site_id,
  name,
  description,
  icon,
  parent_category_id,
  template_fields = [],
  primary_date_field_id,
}: {
  site_id: string
  name: string
  description?: string
  icon?: string
  parent_category_id?: string | null
  template_fields?: ValidatedTemplateField[]
  primary_date_field_id?: string | null
}) {
  try {
    const input = categoryMutationSchema.extend({ site_id: siteIdSchema }).parse({
      site_id,
      name,
      description,
      icon,
      parent_category_id,
      template_fields,
      primary_date_field_id,
    })
    const supabase = await getAuthenticatedClient(true)
    const template = validateTemplateFieldUpdate([], input.template_fields)
    if (!template.valid) throw new Error(template.error)
    assertPrimaryDateField(template.fields, input.primary_date_field_id)
    if (!await supportsSelectFields(supabase, template.fields)) throw new Error(multipleSelectUnavailable)
    await requireManyLinkCapability(supabase, template.fields)
    await validateTemplateTargets(supabase, input.site_id, template.fields)
    const { data, error } = await supabase
      .from('record_categories')
      .insert(input)
      .select()
      .single()
    
    if (error) throw error
    revalidatePath("/records")
    return { category: data }
  } catch (error: unknown) {
    console.error("Error creating category:", error)
    return { error: getRecordActionError(error, "Failed to create category") }
  }
}

function assertPrimaryDateField(fields: RecordCategory["template_fields"] | null, id?: string | null) {
  if (id != null && (!Array.isArray(fields) || !primaryDateField(fields, id))) {
    throw new Error("Choose a date field from this category, or use record creation date.")
  }
}

export async function updateRecordCategory(
  id: string,
  updates: Partial<RecordCategory>,
  expectedUpdatedAt: string,
) {
  try {
    const categoryId = categoryIdSchema.parse(id)
    const safeUpdates = categoryMutationSchema.extend({
      content_markdown: z.string().max(CATEGORY_MARKDOWN_LIMIT).nullable(),
      cover_preset: z.enum(RECORD_CATEGORY_COVER_PRESETS).nullable(),
      cover_asset_id: z.string().uuid().nullable(),
      cover_position: z.number().int().min(0).max(100),
    }).partial().parse(updates)
    if (safeUpdates.cover_asset_id !== undefined || safeUpdates.cover_position !== undefined) {
      if (safeUpdates.cover_preset === undefined || safeUpdates.cover_asset_id === undefined ||
        safeUpdates.cover_position === undefined || (safeUpdates.cover_asset_id && safeUpdates.cover_preset)) {
        return { error: "Invalid category cover" }
      }
    }
    const expectedVersion = z.string().datetime({ offset: true }).parse(expectedUpdatedAt)
    const supabase = await getAuthenticatedClient(safeUpdates.cover_preset !== undefined || safeUpdates.icon !== undefined)
    if (safeUpdates.template_fields !== undefined || safeUpdates.primary_date_field_id != null) {
      const previous = await supabase.from('record_categories').select('site_id, template_fields, updated_at, primary_date_field_id').eq('id', categoryId).maybeSingle()
      if (previous.error || !previous.data) throw new Error("Category not found or access denied")
      if (previous.data.updated_at !== expectedVersion) return { error: "This category changed elsewhere. Reopen the editor before saving again.", conflict: true }
      let dateId = safeUpdates.primary_date_field_id === undefined
        ? previous.data.primary_date_field_id : safeUpdates.primary_date_field_id
      if (safeUpdates.template_fields !== undefined) {
        // The database still checks actual contract edits against stored values.
        const template = validateTemplateFieldUpdate(previous.data.template_fields, safeUpdates.template_fields)
        if (!template.valid) throw new Error(template.error)
        if (safeUpdates.primary_date_field_id === undefined && template.fields.some(field => field.id === dateId && field.hidden)) {
          dateId = safeUpdates.primary_date_field_id = null
        }
        assertPrimaryDateField(template.fields, dateId)
        if (!await supportsSelectFields(supabase, [...(previous.data.template_fields ?? []), ...template.fields])) throw new Error(multipleSelectUnavailable)
        await requireManyLinkCapability(supabase, template.fields)
        await validateTemplateTargets(supabase, previous.data.site_id, visibleRecordFields(template.fields))
        safeUpdates.template_fields = template.fields
      } else {
        assertPrimaryDateField(previous.data.template_fields, dateId)
      }
    }
    const { data, error } = await supabase
      .from('record_categories')
      .update(safeUpdates)
      .eq('id', categoryId)
      .eq('updated_at', expectedVersion)
      .select()
      .maybeSingle()
    
    if (error && safeUpdates.cover_preset !== undefined) {
      return { error: "Unable to save the category cover. Check access and that category covers are available." }
    }
    if (error) throw error
    if (!data) return { error: "This category changed or is no longer available. Reopen the editor before saving again.", conflict: true }
    revalidatePath("/records")
    return { category: data }
  } catch (error: unknown) {
    console.error("Error updating category:", error)
    return { error: getRecordActionError(error, "Failed to update category") }
  }
}

export async function deleteRecordCategory(id: string) {
  return moveCategoryToTrash(id)
}

export async function getRecordTrash(siteId: string) {
  return (await import("./trash-actions")).getRecordTrash(siteId)
}

export async function restoreRecordCategory(id: string) {
  return (await import("./trash-actions")).restoreRecordCategory(id)
}

export async function restoreRecord(id: string) {
  return (await import("./trash-actions")).restoreRecord(id)
}

export type { TrashItem } from "./trash-actions"

export async function resolveRelationsForSidebar(
  entitiesToResolve: { target: string; ids: string[]; targetCategoryId?: string }[],
  siteId: string,
) {
  return resolveRelationsForSidebarAction(entitiesToResolve, siteId)
}


export async function getRecords(siteId: string, categoryId?: string): Promise<{ records: RecordItem[] | null; error: string | null }> {
  try {
    const parsedSiteId = siteIdSchema.parse(siteId)
    const parsedCategoryId = categoryId ? categoryIdSchema.parse(categoryId) : undefined
    const supabase = await getAuthenticatedClient()
    let query = supabase
      .from("records")
      .select("*, record_can_edit, category:record_categories!records_category_site_fkey(id, site_id, name, description, icon, parent_category_id, template_fields, primary_date_field_id, created_at, updated_at)")
      .eq("site_id", parsedSiteId)
      .order("created_at", { ascending: false })
      
    if (parsedCategoryId) {
      query = query.eq("category_id", parsedCategoryId)
    }

    const { data, error } = await query

    if (error) throw error
    
    return { records: (data as RecordItem[]).map(record => projectVisibleRecord(record)), error: null }
  } catch (error: unknown) {
    console.error("Error in getRecords:", error)
    return { records: null, error: getRecordActionError(error, "Failed to fetch records") }
  }
}

export async function getRecordById(id: string): Promise<{ record: RecordItem | null; error: string | null }> {
  try {
    const recordId = recordIdSchema.parse(id)
    const supabase = await getAuthenticatedClient()
    const { data, error } = await supabase
      .from("records")
      .select("*, record_can_edit, category:record_categories!records_category_site_fkey(*)")
      .eq("id", recordId)
      .single()

    if (error) throw error
    return { record: projectVisibleRecord(data as RecordItem), error: null }
  } catch (error: unknown) {
    console.error("Error in getRecordById:", error)
    return { record: null, error: getRecordActionError(error, "Failed to fetch record") }
  }
}

export async function createRecord({
  site_id,
  category_id,
  title,
  description,
  data = {},
  relations = {},
  status = 'draft'
}: {
  site_id: string
  category_id: string
  title: string
  description?: string
  data?: any
  relations?: RecordItem["relations"]
  status?: string
}) {
  try {
    const input = createRecordSchema.parse({
      site_id,
      category_id,
      title,
      description,
      data,
      relations,
      status,
    })
    const supabase = await getAuthenticatedClient(true)
    if (!canCommand("insert")) throw new Error("You do not have permission to create records")
    const validation = await validateRecordWrite(supabase, input)
    if (!validation.valid) throw new Error(validation.error)
    const { site_id: siteId, category_id: categoryId, ...changes } = input
    changes.relations = canonicalRelationWrites(validation.templateFields, changes.relations)
    const { data: record, error } = await supabase
      .rpc('save_record_at_template', {
        p_record_id: null, p_updated_at: null, p_site_id: siteId, p_category_id: categoryId,
        p_template_fields: validation.templateFields, p_changes: changes,
      })
      .single()
    
    if (error) throw error
    revalidatePath("/records")
    scheduleRecordEmbedding(record.id)
    return { record }
  } catch (error: unknown) {
    console.error("Error creating record:", error)
    return { error: getRecordActionError(error, "Failed to create record") }
  }
}

export async function updateRecord(
  id: string,
  updates: Partial<RecordItem>,
  expectedUpdatedAt: string,
) {
  try {
    const recordId = recordIdSchema.parse(id)
    const safeUpdates = updateRecordSchema.parse(updates)
    const expectedVersion = z.string().datetime({ offset: true }).parse(expectedUpdatedAt)
    const supabase = await getAuthenticatedClient()
    if (!canCommand("update")) throw new Error("You do not have permission to update records")
    const previous = await supabase.from('records')
      .select('site_id, category_id, data, relations, status, updated_at').eq('id', recordId).maybeSingle()
    if (previous.error || !previous.data) throw new Error("Record not found or access denied")
    if (previous.data.updated_at !== expectedVersion) {
      return { error: "This record changed elsewhere. Reload before saving again.", conflict: true }
    }
    const persisted = { ...previous.data, data: previous.data.data ?? {}, relations: previous.data.relations ?? {} }
    const validation = await validateRecordWrite(supabase, { ...persisted, ...safeUpdates }, persisted)
    if (!validation.valid) throw new Error(validation.error)
    const { category_id: categoryId = persisted.category_id, ...changes } = safeUpdates
    if (categoryId === persisted.category_id) {
      if (changes.data) changes.data = retainHiddenFieldValues(validation.templateFields, changes.data, persisted.data)
      if (changes.relations) changes.relations = retainHiddenFieldValues(validation.templateFields, changes.relations, persisted.relations)
    }
    if (changes.relations) changes.relations = canonicalRelationWrites(validation.templateFields, changes.relations,
      categoryId === persisted.category_id ? persisted.relations : {})
    const { data: record, error } = await supabase
      .rpc('save_record_at_template', {
        p_record_id: recordId, p_updated_at: expectedVersion, p_site_id: persisted.site_id, p_category_id: categoryId,
        p_template_fields: validation.templateFields, p_changes: changes,
      })
      .maybeSingle()
    
    if (error?.code === "40001") return { error: "The field template changed or is unavailable. Reload before saving again.", conflict: true }
    if (error?.code === "55P03") return { error: "Another Records change is in progress. Try saving again.", retryable: true }
    if (error) throw error
    if (!record) return { error: "This record changed elsewhere. Reload before saving again.", conflict: true }
    revalidatePath("/records")
    scheduleRecordEmbedding(record.id)
    return { record: projectVisibleRecord(record, validation.templateFields) }
  } catch (error: unknown) {
    console.error("Error updating record:", error)
    return { error: getRecordActionError(error, "Failed to update record") }
  }
}

export async function deleteRecord(id: string) {
  return moveRecordToTrash(id)
}

export async function getVectorRelatedRecords(
  recordId: string,
  matchThreshold: number = 0.1,
  matchCount: number = 5
): Promise<{ records: any[] | null; error: string | null }> {
  try {
    const recordIdValue = recordIdSchema.parse(recordId)
    const supabase = await getAuthenticatedClient()
    const { data, error } = await supabase.rpc('match_records_vector', {
      query_record_id: recordIdValue,
      match_threshold: matchThreshold,
      match_count: matchCount
    })

    if (error) throw error
    return { records: data, error: null }
  } catch (error: unknown) {
    console.error("Error in getVectorRelatedRecords:", error)
    return { records: null, error: getRecordActionError(error, "Failed to fetch vector related records") }
  }
}

export async function getHistoricalRelatedRecords(

  categoryId: string,
  relationField: string,
  relationTargetId: string
): Promise<{ records: RecordItem[] | null; error: string | null }> {
  try {
    const parsedCategoryId = categoryIdSchema.parse(categoryId)
    const parsedTargetId = recordIdSchema.parse(relationTargetId)
    const supabase = await getAuthenticatedClient()
    const field = z.string().min(1).max(240).parse(relationField)
    return { records: await readRelationHistory(supabase, parsedCategoryId, field, parsedTargetId), error: null }
  } catch (error: unknown) {
    console.error("Error in getHistoricalRelatedRecords:", error)
    return { records: null, error: getRecordActionError(error, "Failed to fetch historical records") }
  }
}

export type { EntityPreview } from "./entity-preview-actions"

export async function resolveEntityPreviews(
  entitiesToResolve: { target: string; ids: string[]; targetCategoryId?: string }[],
  siteId: string,
) {
  return resolveEntityPreviewsAction(entitiesToResolve, siteId)
}

export async function getRecordsSimilarityEdges(
  siteId: string,
  matchThreshold: number = 0.5,
  matchPerRecord: number = 5
): Promise<{ edges: { source_id: string; target_id: string; similarity: number }[] | null; error: string | null }> {
  try {
    const supabase = await getAuthenticatedClient()
    const { data, error } = await supabase.rpc('get_records_similarity_edges', {
      p_site_id: siteId,
      match_threshold: matchThreshold,
      match_per_record: matchPerRecord
    })

    if (error) throw error
    return { edges: data, error: null }
  } catch (error: unknown) {
    console.error("Error in getRecordsSimilarityEdges:", error)
    return { edges: null, error: getRecordActionError(error, "Failed to fetch similarity edges") }
  }
}


