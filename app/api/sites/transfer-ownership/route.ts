import { NextResponse } from "next/server"
import { z } from "zod"
import { createServiceClient } from "@/lib/supabase/server"
import { confirmPrimaryOwner, ownerActionInput, readOwnerAction } from "@/lib/sites/confirm-owner-request"
import { sendOwnershipInvitation } from "@/lib/sites/send-ownership-invitation"
import { transferFailure } from "@/lib/sites/transfer-outcome.server"

const transferInput = ownerActionInput.extend({ email: z.string().trim().max(254).email().toLowerCase() }).strict()
const decision = z.discriminatedUnion("status", [
  z.object({ status: z.literal("transferred"), newOwnerId: z.string().uuid() }),
  z.object({ status: z.literal("invitation_required"), invitationId: z.string().uuid() }),
])

export async function POST(request: Request) {
  try {
    const input = await readOwnerAction(request, transferInput)
    if (input instanceof Response) return input
    const actor = await confirmPrimaryOwner(request, input)
    if (actor instanceof Response) return actor

    // Owner, location scope for this site, and password have been checked. This
    // dedicated RPC locks the site and rechecks the actor before resolving an email.
    const admin = await createServiceClient(true, { access: "system" })
    const { data, error } = await admin.rpc("request_site_ownership_transfer", {
      p_site_id: input.siteId, p_user_id: actor, p_email: input.email,
    })
    if (error) return transferFailure(error.code)
    const outcome = decision.safeParse(data)
    if (!outcome.success) return transferFailure()
    if (outcome.data.status === "transferred") {
      return NextResponse.json({ success: true, ...outcome.data })
    }

    // Mail is external to the transaction. Never report delivery on provider
    // failure; the owner may resend or cancel the outstanding intent instead.
    try {
      await sendOwnershipInvitation(input.email, outcome.data.invitationId)
    } catch {
      return NextResponse.json({ error: "Invitation delivery could not be confirmed. You can retry sending it or cancel the pending transfer." }, { status: 503 })
    }
    return NextResponse.json({ success: true, status: "invited" })
  } catch {
    return transferFailure()
  }
}
