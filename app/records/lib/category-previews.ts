import { z } from "zod"
import { createClient } from "@/lib/supabase/client"

const id = z.string().uuid()
const page = z.array(z.object({
  category_id: id, title: z.string().max(400).nullable(), body: z.string().max(8000).nullable(),
}).strict()).max(21)

export async function readSharedCategoryPreviews(siteId: string, after: string | null, signal: AbortSignal) {
  const unavailable = "Shared category previews are unavailable."
  if (!id.safeParse(siteId).success || (after !== null && !id.safeParse(after).success) || signal.aborted) throw new Error(unavailable)
  const client = createClient()
  if (client._isDemo || client._isMock) throw new Error(unavailable)
  const { data, error } = await client.rpc("read_my_shared_categories", { p_site_id: siteId, p_after: after })
    .order("category_id").abortSignal(signal)
  const rows = page.safeParse(data)
  if (error || !rows.success || signal.aborted || rows.data.some((row, i) =>
    row.category_id <= (i === 0 ? after ?? "" : rows.data[i - 1].category_id))) throw new Error(unavailable)
  return rows.data
}