import { NextResponse } from "next/server"
import { z } from "zod"
import { requireSiteAccess } from "@/lib/auth/api-site-access"

const siteIdInput = z.string().uuid()
const expiry = z.string().datetime({ offset: true }).nullable()
const headers = { "Cache-Control": "private, no-store" }

export async function GET(request: Request) {
  const siteId = siteIdInput.safeParse(new URL(request.url).searchParams.get("siteId"))
  if (!siteId.success) {
    return NextResponse.json({ error: "Invalid site request" }, { status: 400, headers })
  }

  try {
    const access = await requireSiteAccess(request, siteId.data, { requireManager: true })
    if (access.error) {
      access.error.headers.set("Cache-Control", headers["Cache-Control"])
      return access.error
    }

    const { data, error } = await access.supabase.rpc("read_site_ownership_invitation_expiry", { p_site_id: siteId.data })
    const result = expiry.safeParse(data)
    if (!error && result.success) {
      return NextResponse.json({ expiresAt: result.data }, { headers })
    }
  } catch {
    // Do not expose database or authentication errors to the client.
  }

  return NextResponse.json({ error: "Unable to check for a pending ownership invitation" }, { status: 503, headers })
}