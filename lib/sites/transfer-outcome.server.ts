import "server-only"
import { NextResponse } from "next/server"

export function transferFailure(code?: string) {
  let status = 500
  let error = "Unable to confirm the transfer. Refresh the workspace and check its owner before retrying."
  if (code === "42501") {
    status = 403
    error = "Only the current primary owner can manage this transfer."
  } else if (code === "22023" || code === "P0002") {
    status = 409
    error = "Transfer unavailable. Check the recipient's email and that the site is still active."
  } else if (["23505", "23514", "P0001"].includes(code ?? "")) {
    status = 409
    error = "Transfer not completed. Check the site's memberships and available seats."
  } else if (["55P03", "40P01", "40001"].includes(code ?? "")) {
    status = 409
    error = "Another change is in progress. Refresh the workspace before trying again."
  }
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } })
}
