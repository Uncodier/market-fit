import type { SupabaseClient } from "@supabase/supabase-js"
import type { ValidatedTemplateField } from "./template-validation"

export const multipleSelectUnavailable = "Multiple selections are unavailable. Ask an administrator to verify the Records database migrations."

/** Older installations silently accept unknown template metadata without enforcing it. */
export async function supportsSelectFields(client: Pick<SupabaseClient, "rpc">, fields: ValidatedTemplateField[]) {
  if (!fields.some(field => field.type === "select" && field.multiple === true)) return true
  try {
    const { data, error } = await client.rpc("records_multiselect_ready_v1")
    return error === null && data === true
  } catch {
    return false
  }
}