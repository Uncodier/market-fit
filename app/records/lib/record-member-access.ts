import { z } from "zod"
import { createClient } from "@/lib/supabase/client"

const id = z.string().uuid()
const revision = z.number().int().min(0).max(2147483647)
const roster = z.array(z.object({
  member_id: id, binding: id, acl_revision: revision, display_name: z.string().trim().min(1), can_grant: z.boolean(),
  explicit_access: z.boolean(), inherited_access: z.boolean(),
}))
export type RecordAccessMember = z.infer<typeof roster>[number]

const previews = z.array(z.object({ record_id: id, title: z.string().max(400).nullable(),
  body: z.string().max(8000).nullable() }).strict()).max(21)
export type RecordPreview = z.infer<typeof previews>[number]

export async function readSharedPreviews(siteId: string, after: string | null, signal: AbortSignal): Promise<RecordPreview[]> {
  const unavailable = "Shared previews are unavailable."
  if (!id.safeParse(siteId).success || (after !== null && !id.safeParse(after).success)) throw new Error(unavailable)
  const client = createClient()
  if (client._isDemo || client._isMock) throw new Error(unavailable)
  // POST only; no Next data cache, browser persistence, fallback to records or asset resolver.
  const { data, error } = await client.rpc("read_my_shared_records", { p_site_id: siteId, p_after: after })
    .order("record_id").abortSignal(signal)
  const rows = previews.safeParse(data)
  if (error || !rows.success || signal.aborted || rows.data.some((row, i) =>
    row.record_id <= (i === 0 ? after ?? "" : rows.data[i-1].record_id))) throw new Error(unavailable)
  return rows.data
}

export async function listRecordAccessMembers(recordId: string): Promise<RecordAccessMember[]> {
  const unavailable = "Could not load document access. Check your permissions and try again."
  if (!id.safeParse(recordId).success) throw new Error(unavailable)
  const client = createClient()
  if (client._isDemo || client._isMock) throw new Error(unavailable)
  // PostgREST can cap set-returning functions. Never present a partial roster
  // as the complete set of people whose access the manager can revoke.
  const members = new Map<string, RecordAccessMember>()
  let total: number | undefined
  for (let page = 0; page < 20; page++) {
    const { data, error, count } = await client.rpc("list_record_access_members", { p_record_id: recordId }, { count: "exact" })
      .order("member_id").range(members.size, members.size + 999)
    const rows = roster.safeParse(data)
    if (error || !rows.success || !Number.isSafeInteger(count) || count < 0 || (total !== undefined && count !== total)) throw new Error(unavailable)
    total = count
    for (const row of rows.data) {
      if (members.has(row.member_id)) throw new Error(unavailable)
      members.set(row.member_id, row)
    }
    if (members.size === count) return [...members.values()].sort((a, b) => a.display_name.localeCompare(b.display_name))
    if (!rows.data.length || members.size > count) break
  }
  throw new Error(unavailable)
}

export async function setRecordMemberAccess(recordId: string, memberId: string, binding: string, expectedRevision: number, granted: boolean): Promise<void> {
  const unavailable = "Could not confirm the access change. Reload the member list before trying again."
  if (![recordId, memberId, binding].every(value => id.safeParse(value).success) || !revision.safeParse(expectedRevision).success || typeof granted !== "boolean") throw new Error(unavailable)
  const client = createClient()
  if (client._isDemo || client._isMock) throw new Error(unavailable)
  // No actor, site, role, or inherited state from the browser is authoritative.
  const { error } = await client.rpc("set_record_member_access", {
    p_record_id: recordId, p_member_id: memberId, p_binding: binding, p_expected_revision: expectedRevision, p_granted: granted,
  }).retry(false)
  if (error) throw new Error(unavailable)
}