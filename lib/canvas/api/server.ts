import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { readCurrentSiteIdFromCookieHeader } from '@/lib/auth/current-site-cookie'
import { isUserClientKey, requireDelegatedUser } from '@/lib/auth/delegated-user'
import { isSameOriginRequest } from '@/lib/http/is-same-origin-request'
import { createClient } from '@/lib/supabase/server'
import { isTransientAuthLookupError } from '@/lib/supabase/transient-auth-error'
import { uuidSchema, versionSchema } from '../contracts'
import { errors, type CanvasErrorCode } from '../contracts/errors'

const featuresSchema = z.object({ editor: z.boolean(), assistant: z.boolean(), media: z.boolean() })
export type CanvasAccess = {
  db: SupabaseClient; siteId: string; userId: string; features: z.infer<typeof featuresSchema>
}
export type VerifiedSite = Omit<CanvasAccess, 'features'>
export const protectedHeaders = {
  'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
}
export function canvasJson(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: protectedHeaders })
}

export class CanvasHttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly currentVersion?: number) {
    super(message)
  }
}

export function fail(code: CanvasErrorCode, currentVersion?: number): never {
  throw new CanvasHttpError(errors[code][0], code, errors[code][1], currentVersion)
}
export function requireUuid(value: unknown): string {
  const id = uuidSchema.safeParse(value)
  return id.success ? id.data.toLowerCase() : fail('invalid_input')
}
export function requireVersion(value: unknown): number {
  const parsed = versionSchema.safeParse(typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : value)
  return parsed.success ? parsed.data : fail('invalid_input')
}

async function verifiedActor(request: Request): Promise<{ db: SupabaseClient; userId: string }> {
  const authorization = request.headers.get('authorization')
  if (authorization !== null) {
    const actor = await requireDelegatedUser(authorization)
    if (actor.error) fail(actor.error.status === 503 ? 'unavailable' : 'unauthorized')
    return { db: actor.supabase, userId: actor.userId }
  }
  if (!request.headers.get('cookie')) fail('unauthorized')
  if (request.method !== 'GET' && request.method !== 'HEAD' && !isSameOriginRequest(request)) fail('forbidden')
  if (!isUserClientKey(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)) fail('unavailable')
  const db: SupabaseClient = await createClient(true) // Always a real user-scoped cookie client, including on demo hosts.
  const { data: { user }, error } = await db.auth.getUser()
  if (isTransientAuthLookupError(error)) fail('unavailable')
  if (error || !user || user.is_anonymous || user.role !== 'authenticated') fail('unauthorized')
  return { db, userId: user.id }
}

/** Authenticate and resolve the selector, NOT membership or a feature grant. Each
 * caller must independently authorize its host, current resource and requested action. */
export async function withVerifiedSite(request: Request, handle: (access: VerifiedSite) => Promise<Response>): Promise<Response> {
  try {
    const { db, userId } = await verifiedActor(request)
    const cookie = request.headers.get('cookie')
    if (/(?:^|;\s*)market_fit_demo_site_id=[^;]+/.test(cookie ?? '')) fail('forbidden')
    let siteId: string | null
    try { siteId = readCurrentSiteIdFromCookieHeader(cookie) } catch { return fail('forbidden') }
    if (!siteId || !uuidSchema.safeParse(siteId).success) fail('forbidden')
    siteId = siteId.toLowerCase()
    // Optional tab preconditions can only deny; never use them as the actor or site.
    const actorHint = request.headers.get('x-canvas-expected-actor')
    const siteHint = request.headers.get('x-canvas-expected-site')
    if ((actorHint !== null && actorHint !== userId) || (siteHint !== null && siteHint !== siteId)) fail('forbidden')
    return await handle({ db, siteId, userId })
  } catch (error) {
    if (error instanceof CanvasHttpError) {
      return canvasJson({ error: { code: error.code, message: error.message,
        ...(error.code === 'version_conflict' && error.currentVersion && { current_version: error.currentVersion }),
      } }, error.status)
    }
    // No raw Postgres/Auth errors, source, cursor, or asset metadata in logs or responses.
    return canvasJson({ error: { code: 'unavailable', message: errors.unavailable[1] } }, 503)
  }
}

/** Require the actor's effective Canvas rollout/access in addition to the selector. */
export function withCanvasAccess(request: Request, handle: (access: CanvasAccess) => Promise<Response>): Promise<Response> {
  return withVerifiedSite(request, async access => {
    const { data, error } = await access.db.rpc('read_canvas_features', { p_site_id: access.siteId })
    if (error) fail(error.code === '42501' ? 'forbidden' : 'unavailable')
    if (data?.error?.code === 'forbidden') fail('forbidden')
    const flags = featuresSchema.safeParse(data)
    if (!flags.success) fail('unavailable')
    if (!flags.data.editor) fail('forbidden')
    return handle({ ...access, features: flags.data })
  })
}