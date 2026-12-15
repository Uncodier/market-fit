import "server-only"

import { requireDelegatedUser } from "@/lib/auth/delegated-user"
import { NextResponse } from "next/server"
import { z } from "zod"
import { requireSiteAccess } from "@/lib/auth/api-site-access"
import { lookupCurrentUserSiteRole, SiteRoleLookupError } from "@/lib/auth/site-role-lookup"

type InventoryAccess = Awaited<ReturnType<typeof requireSiteAccess>>

function denied(error: string, status: number): InventoryAccess {
  return { error: NextResponse.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } }) }
}

/** Delegated user JWT boundary. A present invalid header never falls back to cookies. */
export async function requireInventoryApiAccess(request: Request, siteId: string): Promise<InventoryAccess> {
  if (!z.string().uuid().safeParse(siteId).success) return denied("Invalid site", 400)
  const authorization = request.headers.get("authorization")
  if (authorization === null) return requireSiteAccess(request, siteId, { allowLocationScoped: true })
  const actor = await requireDelegatedUser(authorization)
  if (actor.error) return { error: actor.error }
  try {
    const role = await lookupCurrentUserSiteRole(actor.supabase, siteId)
    if (!role) return denied("Forbidden", 403)
    return { ...actor, role }
  } catch (error) {
    if (error instanceof SiteRoleLookupError) return denied(error.message, error.status)
    return denied("Unauthorized", 401)
  }
}
