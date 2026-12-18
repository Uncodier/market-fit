import { z } from "zod"

export const accessId = z.string().uuid()
export const accessRevision = z.number().int().min(0).max(2147483647)
const pageSize = 1000
const pageLimit = 20
const rosterPage = z.array(z.object({
  member_id: accessId, binding: accessId, acl_revision: accessRevision,
  display_name: z.string().trim().min(1), explicit_access: z.boolean(),
  inherited_access: z.boolean(), can_grant: z.boolean(),
})).max(pageSize)
export type AccessMember = z.infer<typeof rosterPage>[number]
type Page = { data: unknown; count?: number | null; error?: unknown }

/** Return a complete roster or fail closed, even when PostgREST caps each page. */
export async function loadMemberRoster(fetchPage: (from: number, to: number) => PromiseLike<Page>, unavailable: string, signal?: AbortSignal) {
  const members: AccessMember[] = []
  let total: number | undefined
  let previous = ""
  for (let i = 0; i < pageLimit && !signal?.aborted; i++) {
    const { data, count, error } = await fetchPage(members.length, members.length + pageSize - 1)
    const rows = rosterPage.safeParse(data)
    if (signal?.aborted || error || !rows.success || typeof count !== "number" || !Number.isSafeInteger(count) ||
      count < 0 || count > pageSize * pageLimit || (total !== undefined && count !== total)) break
    total = count
    for (const member of rows.data) {
      const id = member.member_id.toLowerCase()
      if (id <= previous) throw new Error(unavailable)
      previous = id
      members.push(member)
    }
    if (members.length === count) return members.sort((a, b) => a.display_name.localeCompare(b.display_name))
    if (members.length > count || !rows.data.length) break
  }
  throw new Error(unavailable)
}