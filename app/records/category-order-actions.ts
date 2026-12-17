"use server"

import { z } from "zod"
import { createClient } from "@/lib/supabase/server"

const uuid = z.string().uuid().toLowerCase()
const ids = z.array(uuid).min(2).max(1000)
const request = z.object({ site: uuid, parent: uuid.nullable(), expected: ids, ordered: ids })
const version = z.string().datetime({ offset: true })
const receipt = z.array(z.object({ id: uuid, sidebar_position: z.number().int().nonnegative(),
  previous_updated_at: version.nullable(), updated_at: version })).max(1000)

export async function saveRecordCategoryOrder(siteId: string, parentId: string | null, expectedIds: string[], orderedIds: string[]): Promise<{
  positions?: z.infer<typeof receipt>; error?: string; conflict?: boolean
}> {
  const parsed = request.safeParse({ site: siteId, parent: parentId, expected: expectedIds, ordered: orderedIds })
  const invalid = { error: "Invalid category order." }
  if (!parsed.success) return invalid
  const { site, parent, expected, ordered } = parsed.data
  const siblings = new Set(expected)
  if (siblings.size !== expected.length || ordered.length !== expected.length || new Set(ordered).size !== ordered.length ||
      ordered.some(id => !siblings.has(id) || id === parent)) return invalid
  try {
    const client = await createClient()
    const { data: { user }, error: authError } = await client.auth.getUser()
    if (authError || !user || user.is_anonymous) return { error: "Sign in to reorder categories." }
    const { data, error } = await client.rpc("reorder_record_categories_v1", {
      p_site_id: site, p_parent_id: parent, p_expected_ids: expected, p_ordered_ids: ordered,
    })
    if (error?.code === "40001" || error?.code === "40P01") return { error: "The categories changed or are busy. Check their order and try again.", conflict: true }
    if (error?.code === "42501") return { error: "You do not have permission to change this category order." }
    if (!error) {
      const rows = receipt.safeParse(data)
      if (rows.success && (rows.data.length || expected.every((id, i) => id === ordered[i])) &&
        rows.data.every(p => ordered[p.sidebar_position] === p.id) && new Set(rows.data.map(p => p.id)).size === rows.data.length) {
        return { positions: rows.data }
      }
    }
  } catch { /* Do not replay an ambiguous write or expose transport errors. */ }
  return { error: "Unable to confirm the category order. Refresh Records and try again." }
}