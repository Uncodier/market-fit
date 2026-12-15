import "server-only"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { NextResponse } from "next/server"
import { z } from "zod"

type DelegatedActor = { supabase: SupabaseClient; userId: string; userEmail: string | null; error?: undefined }
  | { error: NextResponse }

function denied(error: string, status: number): DelegatedActor {
  return { error: NextResponse.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } }) }
}

function jwtClaims(token: string): Record<string, unknown> | null {
  if (token.length > 16_384 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null
  try {
    const claims: unknown = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))
    return claims && typeof claims === "object" && !Array.isArray(claims) ? claims as Record<string, unknown> : null
  } catch { return null }
}

/** Format/role denial only; never grants access without Auth verification. */
export function delegatedSubject(token: string): string | null {
  const claims = jwtClaims(token)
  const subject = z.string().uuid().safeParse(claims?.sub)
  return claims?.role === "authenticated" && subject.success ? subject.data : null
}

export function isUserClientKey(key: string | undefined): key is string {
  return !!key && (key.startsWith("sb_publishable_") || jwtClaims(key)?.role === "anon")
}

/** Verifies identity only. Each route must authorize its operation on this user's client. */
export async function requireDelegatedUser(authorization: string): Promise<DelegatedActor> {
  const match = /^Bearer ([A-Za-z0-9_.-]+)$/i.exec(authorization)
  const token = match?.[1]
  const subject = token ? delegatedSubject(token) : null
  // Decoded claims can only deny here. Supabase Auth must validate the token below.
  if (!token || !subject) {
    return denied("Unauthorized", 401)
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  // Fail closed if a privileged key was mistakenly placed in public configuration.
  if (!url || !isUserClientKey(key)) {
    return denied("Delegated authentication is unavailable", 503)
  }
  try {
    const supabase = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const { data: { user }, error } = await supabase.auth.getUser(token)
    if (error || !user || user.is_anonymous || user.role !== "authenticated" || user.id !== subject) {
      return denied("Unauthorized", 401)
    }
    return { supabase, userId: user.id, userEmail: user.email ?? null }
  } catch {
    return denied("Unauthorized", 401)
  }
}
