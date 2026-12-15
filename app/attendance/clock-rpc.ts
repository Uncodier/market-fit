import 'server-only'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'

type Result<T> = { data: T; error: null } | { data: null; error: string }
export const invalid = { data: null, error: 'Invalid attendance request.' } as const

// No generic RPC forwarding action. Authorization is inside each narrow SQL
// function and therefore also covers a direct authenticated PostgREST call.
export async function call<T>(rpc: string, args: Record<string, unknown>, result: z.ZodType<T>, failure: string): Promise<Result<T>> {
  try {
    const db = await createClient(true)
    const { data: user, error: authError } = await db.auth.getUser()
    if (authError || !user?.user?.id) return { data: null, error: 'Sign in to continue.' }
    const { data, error } = await db.rpc(rpc, args)
    const parsed = result.safeParse(data)
    if (!error && parsed.success) return { data: parsed.data, error: null }
  } catch { /* Never return raw database details or log device coordinates. */ }
  return { data: null, error: failure }
}
