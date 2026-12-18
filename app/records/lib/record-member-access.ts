import { z } from "zod"
import { createClient } from "@/lib/supabase/client"
import { accessId as id, accessRevision, loadMemberRoster, type AccessMember } from "./member-access-roster"

export type RecordAccessMember = AccessMember

const previews = z.array(z.object({ record_id: id, title: z.string().max(400).nullable(),
  body: z.string().max(8000).nullable() }).strict()).max(21)
export type RecordPreview = z.infer<typeof previews>[number]

export async function readSharedPreviews(siteId: string, after: string | null, signal: AbortSignal): Promise<RecordPreview[]> {
  const unavailable = "Shared previews are unavailable."
  if (!id.safeParse(siteId).success || (after !== null && !id.safeParse(after).success)) throw new Error(unavailable)
  const client = createClient()
  if (client._isDemo || client._isMock) throw new Error(unavailable)
  const { data, error } = await client.rpc("read_my_shared_records", { p_site_id: siteId, p_after: after })
    .order("record_id").abortSignal(signal)
  const rows = previews.safeParse(data)
  if (error || !rows.success || signal.aborted || rows.data.some((row, i) =>
    row.record_id <= (i === 0 ? after ?? "" : rows.data[i - 1].record_id))) throw new Error(unavailable)
  return rows.data
}

export async function listRecordAccessMembers(recordId: string, signal?: AbortSignal): Promise<RecordAccessMember[]> {
  const unavailable = "Could not load document access. Check your permissions and try again."
  if (!id.safeParse(recordId).success || signal?.aborted) throw new Error(unavailable)
  const client = createClient()
  if (client._isDemo || client._isMock) throw new Error(unavailable)
  return loadMemberRoster((from, to) => {
    const page = client.rpc("list_record_access_members", { p_record_id: recordId }, { count: "exact" }).order("member_id").range(from, to)
    return signal ? page.abortSignal(signal) : page
  }, unavailable, signal)
}

export async function setRecordMemberAccess(recordId: string, memberId: string, binding: string, expectedRevision: number, granted: boolean): Promise<void> {
  const unavailable = "Could not confirm the access change. Reload the member list before trying again."
  if (![recordId, memberId, binding].every(value => id.safeParse(value).success) || !accessRevision.safeParse(expectedRevision).success || typeof granted !== "boolean") throw new Error(unavailable)
  const client = createClient()
  if (client._isDemo || client._isMock) throw new Error(unavailable)
  // No actor, site, role, or inherited state from the browser is authoritative.
  const result = await client.rpc("set_record_member_access", {
    p_record_id: recordId, p_member_id: memberId, p_binding: binding, p_expected_revision: expectedRevision, p_granted: granted,
  }).retry(false)
  if (result?.error !== null) throw new Error(unavailable)
}