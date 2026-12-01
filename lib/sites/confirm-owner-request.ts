import "server-only"
import { NextResponse } from "next/server"
import { createClient as createAuthClient } from "@supabase/supabase-js"
import { z } from "zod"
import { requireSiteAccess } from "@/lib/auth/api-site-access"
import {
  decodeRequestBody,
  readLimitedRequestBody,
  RequestBodyTooLargeError,
} from "@/lib/http/read-limited-request-body"
import { checkRateLimit, hashRedisKeyPart, rateLimitError } from "@/lib/redis/control-plane"

export const ownerActionInput = z.object({
  siteId: z.string().uuid(),
  password: z.string().min(1).max(1024),
}).strict()

export async function readOwnerAction<T>(request: Request, schema: z.ZodType<T>): Promise<T | NextResponse> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return NextResponse.json({ error: "Expected a JSON request" }, { status: 415 })
  }
  try {
    return schema.parse(JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 8192))))
  } catch (error) {
    const tooLarge = error instanceof RequestBodyTooLargeError
    return NextResponse.json({ error: tooLarge ? "Request is too large" : "Invalid site request" }, { status: tooLarge ? 413 : 400 })
  }
}

export async function confirmPrimaryOwner(request: Request, { siteId, password }: z.infer<typeof ownerActionInput>): Promise<string | NextResponse> {
  const access = await requireSiteAccess(request, siteId, { requireManager: true })
  if (access.error) return access.error

  // Delegated owners and administrators cannot perform primary-owner operations.
  const { data: site, error: siteError } = await access.supabase
    .from("sites")
    .select("user_id, archived_at")
    .eq("id", siteId)
    .maybeSingle()
  if (siteError) {
    return NextResponse.json({ error: "Unable to verify site ownership" }, { status: 503 })
  }
  if (!site || site.user_id !== access.userId) {
    return NextResponse.json({ error: "Only the primary owner can perform this action" }, { status: 403 })
  }
  if (site.archived_at) {
    return NextResponse.json({ error: "This site is already archived" }, { status: 409 })
  }

  const userHash = await hashRedisKeyPart(access.userId)
  // Keep the original archive bucket: both actions must share one password-attempt budget.
  const limit = await checkRateLimit(`rl:v1:site-archive:user:${userHash}`, {
    limit: 5,
    windowSeconds: 300,
    failureMode: "closed",
  })
  if (!limit.allowed) return rateLimitError(limit)
  if (!access.userEmail) {
    return NextResponse.json({ error: "An account password is required for this action" }, { status: 400 })
  }

  // Verify on an isolated, non-persistent client. Never replace the browser's
  // session (including its MFA assurance) with this password-only session.
  const verifier = createAuthClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  )
  const { data: verified, error: passwordError } = await verifier.auth.signInWithPassword({
    email: access.userEmail,
    password,
  })
  if (passwordError || verified.user?.id !== access.userId) {
    return NextResponse.json({ error: "Password verification failed. Check your password and try again." }, { status: 403 })
  }

  return access.userId
}
