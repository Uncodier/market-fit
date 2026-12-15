import { NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/server"
import { confirmPrimaryOwner, ownerActionInput, readOwnerAction } from "@/lib/sites/confirm-owner-request"

export async function POST(request: Request) {
  try {
    const input = await readOwnerAction(request, ownerActionInput)
    if (input instanceof Response) return input
    const ownerId = await confirmPrimaryOwner(request, input)
    if (ownerId instanceof Response) return ownerId

    // Privileged access is created only after ownership and password checks.
    // The RPC rechecks ownership under a row lock and commits all changes together.
    const admin = await createServiceClient(true)
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: archived, error: archiveError } = await admin.rpc("archive_site", {
        p_site_id: input.siteId,
        p_actor_id: ownerId,
      })
      if (!archiveError && archived === true) return NextResponse.json({ success: true })
      // Updating an existing domain locks its row before its parent-site trigger.
      // Only retry confirmed PostgreSQL transaction rollbacks, never an ambiguous
      // network failure or a mutation that may already have committed.
      if (!["40P01", "40001"].includes(archiveError?.code ?? "") || attempt === 2) break
      await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)))
    }
    return NextResponse.json({ error: "Unable to archive the site. Please try again." }, { status: 500 })
  } catch {
    // Do not log request bodies, passwords, sessions, or provider errors.
    return NextResponse.json({ error: "Unable to archive the site. Please try again." }, { status: 500 })
  }
}