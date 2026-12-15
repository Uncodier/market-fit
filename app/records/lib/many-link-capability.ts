import type { SupabaseClient } from "@supabase/supabase-js"
import type { ValidatedTemplateField } from "./template-validation"

export const manyLinksUnavailable = "Multiple links are unavailable. Ask an administrator to verify the Records database migrations, then reopen the editor."

/** Never infer readiness from client flags, the absence of an RPC error, or truthy JSON. */
export async function readManyLinkCapability(client: Pick<SupabaseClient, "rpc">): Promise<boolean> {
  try {
    const result = await client.rpc("records_many_links_ready_v1")
    return result.error === null && result.data === true
  } catch {
    return false
  }
}

export async function requireManyLinkCapability(client: Pick<SupabaseClient, "rpc">, fields: ValidatedTemplateField[]) {
  if (fields.some(field => field.relationCardinality === "many") && !await readManyLinkCapability(client)) {
    throw new Error(manyLinksUnavailable)
  }
}