import "server-only"

import type { createClient } from "@/lib/supabase/server"
import { retryPostgrestRead } from '@/lib/supabase/retry-read'

export class SiteRoleLookupError extends Error {
  readonly status = 503
  constructor() { super("Site access could not be verified. Please try again.") }
}

export async function lookupCurrentUserSiteRole(
  supabase: Awaited<ReturnType<typeof createClient>>,
  siteId: string,
): Promise<string | null> {
  // Only retry an unavailable lookup, never an affirmative permission denial.
  // No data or cache reads are allowed until membership is verified.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8_000)
  try {
    const { signal } = controller
    const { data: role, error } = await retryPostgrestRead<{ data: unknown; error: unknown; status?: number }>(() => {
      // The read-only RPC uses POST, which PostgREST does not retry natively.
      const query = supabase.rpc("current_user_site_role", { p_site_id: siteId })
      return typeof query.abortSignal === 'function' ? query.abortSignal(signal) : query
    }, signal)
    if (!error && (role === null || typeof role === "string")) return role || null
  } catch {
    throw new SiteRoleLookupError()
  } finally {
    clearTimeout(timer)
  }
  throw new SiteRoleLookupError()
}