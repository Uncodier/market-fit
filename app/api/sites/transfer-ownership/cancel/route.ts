import { NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/server"
import { confirmPrimaryOwner, ownerActionInput, readOwnerAction } from "@/lib/sites/confirm-owner-request"
import { transferFailure } from "@/lib/sites/transfer-outcome.server"

export async function POST(request: Request) {
  try {
    const input = await readOwnerAction(request, ownerActionInput)
    if (input instanceof Response) return input
    const actor = await confirmPrimaryOwner(request, input)
    if (actor instanceof Response) return actor

    // Same site-scoped, password-confirmed primary-owner boundary as issuance.
    const admin = await createServiceClient(true, { access: "system" })
    const { data, error } = await admin.rpc("cancel_site_ownership_transfer", {
      p_site_id: input.siteId, p_user_id: actor,
    })
    return !error && data === true ? NextResponse.json({ success: true }) : transferFailure(error?.code)
  } catch {
    return transferFailure()
  }
}
