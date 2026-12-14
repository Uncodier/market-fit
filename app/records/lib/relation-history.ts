import type { SupabaseClient } from "@supabase/supabase-js"
import type { RecordItem } from "../actions"
import { canonicalRecordId } from "./record-uuid"

const PAGE = 200
const MAX_MATCHES = 1000

/** Pre-migration scalar compatibility. Only enter on an absent RPC; never
 * retry an authorization failure. Read caller-visible source rows in bounded
 * pages and fail rather than report partial analytics on larger categories. */
async function legacyPageReader(client: SupabaseClient, categoryId: string, fieldName: string, target: string) {
  const category = await client.from("record_categories").select("site_id, template_fields")
    .eq("id", categoryId).is("deleted_at", null).maybeSingle()
  if (category.error || !category.data) throw new Error("Category not found or access denied")
  const field = Array.isArray(category.data.template_fields) && category.data.template_fields.find(
    f => f?.name === fieldName && f.type === "relation",
  )
  if (!field) throw new Error("Unknown relation field")
  if (field.relationCardinality !== undefined && field.relationCardinality !== "one") {
    throw new Error("Record relation history migration required")
  }
  const matches: RecordItem[] = []
  let after: string | null = null
  for (let scanned = 0; ; ) {
    let query = client.from("records").select("*").eq("site_id", category.data.site_id)
      .eq("category_id", categoryId).is("deleted_at", null).order("id").limit(PAGE)
    if (after) query = query.gt("id", after)
    const { data, error } = await query
    if (error) throw error
    if (!data?.length) return matches
    scanned += data.length
    if (scanned > MAX_MATCHES) throw new Error("Record relation history migration required for this category")
    after = data[data.length - 1].id
    for (const row of data) {
      const value = row.relations?.[fieldName]
      if (typeof value === "string" && canonicalRecordId(value) === target) matches.push(row as RecordItem)
    }
  }
}

export async function readRelationHistory(client: SupabaseClient, categoryId: string, fieldName: string, id: string) {
  const target = canonicalRecordId(id)
  let records: RecordItem[] = []
  let after: string | null = null
  for (;;) {
    const { data, error }: { data: RecordItem[] | null; error: { code: string } | null } = await client.rpc("record_relation_history_page", {
      p_category_id: categoryId, p_field: fieldName, p_target_id: target, p_after_id: after,
    }).order("id")
    if (!after && error?.code === "PGRST202") {
      records = await legacyPageReader(client, categoryId, fieldName, target)
      break
    }
    if (error) throw error
    if (!data?.length) break
    records.push(...data)
    if (records.length > MAX_MATCHES) throw new Error("History exceeds 1,000 matching records")
    after = data[data.length - 1].id
  }
  // Keep the chronological contract independently of the stable UUID cursor.
  return records.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id))
}