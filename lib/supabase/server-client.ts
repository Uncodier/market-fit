import { createDemoMockClient } from "@/lib/demo-data/mock-client"
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import type { Database } from "@/lib/types/database.types"
import type { SupabaseClient } from '@supabase/supabase-js'
import { locationGuardedServiceFetch, type ServiceAccessMode } from "./service-location-guard"

// Create a Supabase client for use in API routes
export function createApiClient(siteId?: string | null): SupabaseClient {
  if (siteId && siteId.startsWith("demo-")) return createDemoMockClient(siteId) as unknown as SupabaseClient;

  return createSupabaseClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}

// Create a service client with elevated permissions for admin operations
export function createServiceApiClient(siteId?: string | null, options: { access?: ServiceAccessMode; requestTimeoutMs?: number } = {}): SupabaseClient {
  if (siteId && siteId.startsWith("demo-")) return createDemoMockClient(siteId) as unknown as SupabaseClient;

  const serviceFetch = locationGuardedServiceFetch(options.access)
  const timeout = options.requestTimeoutMs
  const boundedFetch: typeof fetch = timeout === undefined ? serviceFetch : async (input, init) => {
    const deadline = AbortSignal.timeout(timeout)
    try {
      return await serviceFetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline })
    } catch {
      // Auth may log a thrown fetch error. Never hand it transport details.
      throw new Error('Service request unavailable')
    }
  }
  return createSupabaseClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { global: { fetch: boundedFetch } }
  )
} 