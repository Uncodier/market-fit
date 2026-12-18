import { z } from "zod"
import { createClient } from "@/lib/supabase/client"
import { accessId, accessRevision, loadMemberRoster } from "./member-access-roster"

export type { AccessMember as CategoryAccessMember } from "./member-access-roster"

export async function listCategoryAccessMembers(categoryId: string, signal?: AbortSignal) {
  const unavailable = "Could not load category access."
  if (!accessId.safeParse(categoryId).success || signal?.aborted) throw new Error(unavailable)
  const client = createClient()
  if (client._isDemo || client._isMock) throw new Error(unavailable)
  return loadMemberRoster((from, to) => {
    const page = client.rpc("list_category_access_members", { p_category_id: categoryId }, { count: "exact" })
      .order("member_id").range(from, to)
    return signal ? page.abortSignal(signal) : page
  }, unavailable, signal)
}

const decision = z.object({
  p_category_id: accessId, p_member_id: accessId, p_binding: accessId,
  p_expected_revision: accessRevision, p_granted: z.boolean(),
})

export async function setCategoryMemberAccess(categoryId: string, memberId: string, binding: string, expectedRevision: number, granted: boolean): Promise<void> {
  const unavailable = "Could not confirm the category access change. Reload the member list before trying again."
  const args = decision.safeParse({ p_category_id: categoryId, p_member_id: memberId, p_binding: binding,
    p_expected_revision: expectedRevision, p_granted: granted })
  if (!args.success) throw new Error(unavailable)
  const client = createClient()
  if (client._isDemo || client._isMock) throw new Error(unavailable)
  // Only the roster's membership binding and revision may identify this decision.
  // An ambiguous network failure requires a fresh read, not a replay.
  const result = await client.rpc("set_category_member_access", args.data).retry(false)
  if (result?.error !== null) throw new Error(unavailable)
}