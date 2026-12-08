'use server'

import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { branch, instant, uuid } from '../clock-contract'

// Do not export a generic RPC bridge. All three allowlisted functions also
// enforce authorization in PostgreSQL for direct PostgREST calls.
async function rpc<T>(name: string, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const db = await createClient(true)
    const { data: identity, error: authError } = await db.auth.getUser()
    if (authError || !identity.user?.id || identity.user.is_anonymous) return null
    const { data, error } = await db.rpc(name, args)
    const result = schema.safeParse(data)
    return !error && result.success ? result.data : null
  } catch { return null }
}

export async function issueLivePreview(input: unknown) {
  const parsed = branch.extend({ displayId: uuid.nullable() }).strict().safeParse(input)
  if (!parsed.success) return null
  const { siteId, locationId, displayId } = parsed.data
  return rpc('attendance_preview_live_display', { p_site: siteId, p_location: locationId, p_display: displayId },
    z.object({ token: uuid, displayId: uuid, expiresAt: instant }))
}

export async function revokeLivePreview(input: unknown) {
  const parsed = branch.safeParse(input)
  if (!parsed.success) return null
  return rpc('attendance_revoke_live_display', { p_site: parsed.data.siteId, p_location: parsed.data.locationId }, z.literal(true))
}

export async function scanLivePreview(input: unknown) {
  const parsed = z.object({ token: uuid }).strict().safeParse(input)
  if (!parsed.success) return null
  return rpc('attendance_resolve_live_preview', { p_token: parsed.data.token },
    z.object({ branchName: z.string(), status: z.literal('not_recorded') }))
}